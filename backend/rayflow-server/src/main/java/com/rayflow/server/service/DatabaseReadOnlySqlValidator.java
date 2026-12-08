package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.enums.DataSourceEngine;

import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Guards the native JDBC query path. Database grants still govern which objects can be read. */
final class DatabaseReadOnlySqlValidator {

    private static final String COMMON_TOKENS = "(?<word>[A-Za-z_][A-Za-z_0-9$]*)"
            + "|(?<literal>'(?:''|[^'])*+'|\"(?:\"\"|[^\"])*+\")";
    private static final Pattern STANDARD = Pattern.compile(COMMON_TOKENS);
    private static final Pattern SQL_SERVER = Pattern.compile(COMMON_TOKENS + "|\\[(?:\\]\\]|[^\\]])*+\\]");
    private static final Pattern MYSQL = Pattern.compile(COMMON_TOKENS + "|`(?:``|[^`])*+`");
    private static final Pattern DOLLAR_QUOTE = Pattern.compile("\\$(?:[A-Za-z_][A-Za-z_0-9]*)?\\$");
    private static final Set<String> MUTATIONS = Set.of(
            "INSERT", "UPDATE", "DELETE", "UPSERT", "REPLACE", "MERGE", "CREATE", "DROP", "ALTER", "TRUNCATE",
            "GRANT", "REVOKE", "LOAD", "EXPORT", "KILL", "CALL", "SET", "USE", "INTO", "OUTFILE", "DUMPFILE",
            "EXEC", "EXECUTE", "COPY", "DBCC", "OPENROWSET", "OPENQUERY", "OPENDATASOURCE", "WAITFOR",
            "COMMIT", "ROLLBACK", "BEGIN", "DECLARE", "BACKUP", "RESTORE", "VACUUM");

    private DatabaseReadOnlySqlValidator() {
    }

    static String validate(String rawSql, String statementType, DataSourceEngine engine) {
        if (!"QUERY".equals(statementType)) {
            throw invalid("该数据源仅支持只读 SQL 查询");
        }
        String sql = rawSql == null ? "" : rawSql.strip();
        if (sql.length() > 20_000) throw invalid("SQL 不能超过 20000 字符");
        if (sql.isEmpty()) throw invalid("SQL 不能为空");

        boolean mysqlDialect = engine == DataSourceEngine.MYSQL || engine == DataSourceEngine.DORIS;
        Matcher token = (mysqlDialect ? MYSQL : engine == DataSourceEngine.SQLSERVER ? SQL_SERVER : STANDARD).matcher(sql);
        Matcher dollarQuote = engine == DataSourceEngine.POSTGRESQL ? DOLLAR_QUOTE.matcher(sql) : null;
        boolean started = false;
        boolean terminated = false;
        for (int index = 0; index < sql.length();) {
            char current = sql.charAt(index);
            if (Character.isWhitespace(current)) {
                index++;
                continue;
            }
            if (sql.startsWith("/*", index)) {
                int end = sql.indexOf("*/", index + 2);
                int nested = sql.indexOf("/*", index + 2);
                if (end < 0 || nested >= 0 && nested < end
                        || sql.startsWith("/*!", index) || sql.regionMatches(true, index, "/*M!", 0, 4)) {
                    throw invalid("SQL 包含不支持的块注释");
                }
                index = end + 2;
                continue;
            }
            if (isLineComment(sql, index, mysqlDialect)) {
                while (index < sql.length() && sql.charAt(index) != '\n' && sql.charAt(index) != '\r') index++;
                continue;
            }
            if (terminated) throw invalid("只允许执行单条 SQL");
            if (started && dollarQuote != null && current == '$' && dollarQuote.region(index, sql.length()).lookingAt()) {
                String delimiter = dollarQuote.group();
                int end = sql.indexOf(delimiter, dollarQuote.end());
                if (end < 0) throw invalid("SQL 字符串未闭合");
                index = end + delimiter.length();
                continue;
            }
            if (token.region(index, sql.length()).lookingAt()) {
                String word = token.group("word");
                if (word != null) word = word.toUpperCase(Locale.ROOT);
                if (!started && !"SELECT".equals(word) && !"WITH".equals(word)) {
                    throw invalid("仅允许执行 SELECT 查询");
                }
                if (word != null && MUTATIONS.contains(word)
                        && !("REPLACE".equals(word) && sql.substring(token.end()).stripLeading().startsWith("("))) {
                    throw invalid("SQL 包含写入或管理语句");
                }
                String literal = token.group("literal");
                if (engine != DataSourceEngine.SQLSERVER && literal != null
                        && (literal.contains("\\'") || literal.contains("\\\""))) {
                    throw invalid("请使用成对引号转义 SQL 字符串");
                }
                started = true;
                index = token.end();
                continue;
            }
            if (!started || current == '\'' || current == '"' || mysqlDialect && current == '`'
                    || engine == DataSourceEngine.SQLSERVER && current == '[') {
                throw invalid("无法识别的只读 SQL");
            }
            if (current == ';') terminated = true;
            index++;
        }
        if (!started) throw invalid("SQL 不能为空");
        return sql;
    }

    private static boolean isLineComment(String sql, int index, boolean mysqlDialect) {
        if (mysqlDialect && sql.charAt(index) == '#') return true;
        return sql.startsWith("--", index) && (!mysqlDialect || index + 2 == sql.length()
                || Character.isWhitespace(sql.charAt(index + 2)));
    }

    private static BusinessException invalid(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }
}
