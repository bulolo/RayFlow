package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;

import java.util.Locale;
import java.util.regex.Pattern;

/** Guardrail for scheduler SQL nodes, which are intended for read-only checks. */
public final class StarRocksReadOnlySql {

    private static final Pattern MUTATING_KEYWORDS = Pattern.compile(
            "\\b(INSERT|UPDATE|DELETE|UPSERT|REPLACE|CREATE|DROP|ALTER|TRUNCATE|GRANT|REVOKE|LOAD|EXPORT|KILL|CALL|SET|USE|INTO|OUTFILE|DUMPFILE)\\b",
            Pattern.CASE_INSENSITIVE);

    private StarRocksReadOnlySql() {
    }

    public static String validate(String rawSql) {
        String sql = rawSql == null ? "" : rawSql.trim();
        if (sql.isBlank()) {
            throw invalid("SQL 不能为空");
        }
        if (sql.length() > 20_000) {
            throw invalid("SQL 不能超过 20000 字符");
        }
        if (sql.endsWith(";")) {
            sql = sql.substring(0, sql.length() - 1).trim();
        }
        if (sql.contains(";")) {
            throw invalid("只允许执行单条 SQL");
        }

        String withoutComments = sql.replaceAll("(?s)/\\*.*?\\*/", " ")
                .replaceAll("(?m)--.*$", " ")
                .replaceAll("(?m)#.*$", " ");
        String withoutQuotedText = withoutComments
                .replaceAll("'(?:''|\\\\.|[^'])*'", "''")
                .replaceAll("\"(?:\"\"|\\\\.|[^\"])*\"", "\"\"")
                .replaceAll("`(?:``|[^`])*`", "``");
        String normalized = withoutQuotedText.stripLeading().toUpperCase(Locale.ROOT);
        if (!(normalized.matches("(?s)^SELECT\\b.*") || normalized.matches("(?s)^WITH\\b.*"))) {
            throw invalid("仅允许执行 SELECT 查询");
        }
        if (MUTATING_KEYWORDS.matcher(withoutQuotedText).find()) {
            throw invalid("调度 SQL 仅允许只读查询，请移除写入或管理语句");
        }
        return sql;
    }

    private static BusinessException invalid(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }
}
