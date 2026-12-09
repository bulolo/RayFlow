package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Restricts native command mode to one DML statement; database grants remain the final control. */
final class DatabaseCommandSqlValidator {
    private static final Pattern FIRST_WORD = Pattern.compile("(?is)\\G([A-Za-z_][A-Za-z_0-9]*)");
    private static final Set<String> DML = Set.of("INSERT", "UPDATE", "DELETE", "MERGE");
    private DatabaseCommandSqlValidator() { }

    static String validate(String rawSql) {
        String sql = rawSql == null ? "" : rawSql.strip();
        if (sql.isEmpty()) throw invalid("SQL 不能为空");
        if (sql.length() > 20_000) throw invalid("SQL 不能超过 20000 字符");
        int start = skipTrivia(sql, 0);
        Matcher first = FIRST_WORD.matcher(sql);
        if (!first.find(start) || !DML.contains(first.group(1).toUpperCase(Locale.ROOT))) {
            throw invalid("COMMAND 模式只允许 INSERT、UPDATE、DELETE 或 MERGE");
        }
        boolean terminated = false;
        for (int i = start; i < sql.length();) {
            char c = sql.charAt(i);
            if (c == '\'' || c == '"' || c == '`' || c == '[') {
                char close = c == '[' ? ']' : c;
                i++;
                boolean closed = false;
                while (i < sql.length()) {
                    if (sql.charAt(i) == close) {
                        if (i + 1 < sql.length() && sql.charAt(i + 1) == close) { i += 2; continue; }
                        i++; closed = true; break;
                    }
                    if (c == '\'' && sql.charAt(i) == '\\' && i + 1 < sql.length()) i += 2;
                    else i++;
                }
                if (!closed) throw invalid("SQL 中存在未闭合的字符串或标识符");
                continue;
            }
            if (sql.startsWith("--", i)) { while (i < sql.length() && sql.charAt(i) != '\n' && sql.charAt(i) != '\r') i++; continue; }
            if (sql.startsWith("/*", i)) {
                int end = sql.indexOf("*/", i + 2);
                if (end < 0) throw invalid("SQL 中存在未闭合的注释");
                i = end + 2; continue;
            }
            if (c == ';') {
                if (terminated || skipTrivia(sql, i + 1) < sql.length()) throw invalid("一个 DB SQL 作业只允许执行一条 SQL 语句");
                terminated = true;
            }
            i++;
        }
        return sql;
    }

    private static int skipTrivia(String sql, int start) {
        int i = start;
        while (i < sql.length()) {
            if (Character.isWhitespace(sql.charAt(i))) { i++; continue; }
            if (sql.startsWith("--", i)) { while (i < sql.length() && sql.charAt(i) != '\n' && sql.charAt(i) != '\r') i++; continue; }
            if (sql.startsWith("/*", i)) { int end = sql.indexOf("*/", i + 2); if (end < 0) return sql.length(); i = end + 2; continue; }
            break;
        }
        return i;
    }

    private static BusinessException invalid(String message) { return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message); }
}
