package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;

import java.util.Locale;

/** Validates the single statement allowed for each StarRocks SQL job mode. */
public final class StarRocksSchedulerSql {

    private StarRocksSchedulerSql() {
    }

    public static String validate(String rawSql, String executionMode) {
        String sql = rawSql == null ? "" : rawSql.trim();
        if (sql.isBlank()) throw invalid("SQL 不能为空");
        if (sql.length() > 20_000) throw invalid("SQL 不能超过 20000 字符");
        if (sql.endsWith(";")) sql = sql.substring(0, sql.length() - 1).trim();
        if (sql.contains(";")) throw invalid("一个 StarRocks SQL 作业只允许执行一条 SQL 语句");

        String normalized = sql.replaceAll("(?s)/\\*.*?\\*/", " ")
                .replaceAll("(?m)--.*$", " ")
                .replaceAll("(?m)#.*$", " ")
                .stripLeading().toUpperCase(Locale.ROOT);
        if ("QUERY".equals(executionMode) || "CHECK".equals(executionMode)) {
            return StarRocksReadOnlySql.validate(sql);
        }
        if ("COMMAND".equals(executionMode)) {
            if (!(normalized.matches("(?s)^INSERT\\b.*")
                    || normalized.matches("(?s)^UPDATE\\b.*")
                    || normalized.matches("(?s)^DELETE\\b.*"))) {
                throw invalid("写入模式目前只支持 INSERT、UPDATE、DELETE");
            }
            return sql;
        }
        throw invalid("SQL 执行方式无效");
    }

    private static BusinessException invalid(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }
}
