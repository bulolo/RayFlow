package com.rayflow.server.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.request.scheduler.SchedulerResultAssertionRequest;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

public final class DatabaseSqlResultAssertionEvaluator {

    private static final ObjectMapper JSON = new ObjectMapper();

    private DatabaseSqlResultAssertionEvaluator() {
    }

    public static Evaluation evaluate(
            DatabaseSqlExecutionService.QuerySummary result,
            String assertionsJson,
            String logic) {
        if (assertionsJson == null || assertionsJson.isBlank()) {
            return new Evaluation(result.rowCount() == 0, "返回行数 = 0");
        }
        try {
            List<SchedulerResultAssertionRequest> assertions = JSON.readValue(
                    assertionsJson, new TypeReference<>() {});
            if (assertions == null || assertions.isEmpty()) {
                throw invalid("至少配置一条结果断言");
            }
            List<AssertionOutcome> outcomes = assertions.stream().map(assertion -> test(assertion, result)).toList();
            boolean passed = "OR".equalsIgnoreCase(logic)
                    ? outcomes.stream().anyMatch(AssertionOutcome::passed)
                    : outcomes.stream().allMatch(AssertionOutcome::passed);
            String details = outcomes.stream().map(AssertionOutcome::description).reduce((a, b) -> a + "；" + b).orElse("");
            return new Evaluation(passed, details);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw invalid("结果断言配置无法解析");
        }
    }

    private static AssertionOutcome test(SchedulerResultAssertionRequest assertion, DatabaseSqlExecutionService.QuerySummary result) {
        if (assertion == null || assertion.getOperator() == null) throw invalid("结果断言缺少比较方式");
        Object actual;
        if ("ROW_COUNT".equals(assertion.getTarget())) {
            actual = result.rowCount();
        } else if ("COLUMN".equals(assertion.getTarget())) {
            if (result.rowCount() != 1 || result.firstRow() == null) {
                throw invalid("列值断言要求 SQL 恰好返回一行汇总结果");
            }
            actual = findColumn(result.firstRow(), assertion.getColumn());
        } else {
            throw invalid("结果断言目标无效");
        }
        String operator = assertion.getOperator();
        boolean passed;
        if ("IS_NULL".equals(operator)) {
            passed = actual == null;
        } else if ("IS_NOT_NULL".equals(operator)) {
            passed = actual != null;
        } else {
            if (assertion.getExpectedValue() == null) throw invalid("该断言需要填写期望值");
            if (actual == null) {
                // SQL comparisons with NULL are UNKNOWN. Require an explicit IS_NULL
                // assertion instead of treating NULL as unequal to every value.
                passed = false;
            } else {
                if (!List.of("EQ", "NE", "GT", "GTE", "LT", "LTE").contains(operator)) {
                    throw invalid("结果断言比较方式无效");
                }
                try {
                    int compared = new BigDecimal(String.valueOf(actual)).compareTo(new BigDecimal(assertion.getExpectedValue()));
                    passed = switch (operator) {
                        case "EQ" -> compared == 0;
                        case "NE" -> compared != 0;
                        case "GT" -> compared > 0;
                        case "GTE" -> compared >= 0;
                        case "LT" -> compared < 0;
                        case "LTE" -> compared <= 0;
                        default -> false;
                    };
                } catch (NumberFormatException e) {
                    if ("EQ".equals(operator)) passed = String.valueOf(actual).equals(assertion.getExpectedValue());
                    else if ("NE".equals(operator)) passed = !String.valueOf(actual).equals(assertion.getExpectedValue());
                    else throw invalid("大小比较只支持数值，请确认 SQL 返回数值列");
                }
            }
        }
        String target = "ROW_COUNT".equals(assertion.getTarget()) ? "返回行数" : "列 " + assertion.getColumn();
        String expected = assertion.getExpectedValue() == null ? "" : " " + assertion.getExpectedValue();
        String description = target + " " + operatorLabel(operator) + expected + "（实际 " + String.valueOf(actual) + "，" + (passed ? "通过" : "未通过") + "）";
        return new AssertionOutcome(passed, description);
    }

    private static String operatorLabel(String operator) {
        return switch (operator) {
            case "EQ" -> "=";
            case "NE" -> "≠";
            case "GT" -> ">";
            case "GTE" -> "≥";
            case "LT" -> "<";
            case "LTE" -> "≤";
            case "IS_NULL" -> "为空";
            case "IS_NOT_NULL" -> "非空";
            default -> operator;
        };
    }

    private static Object findColumn(Map<String, Object> row, String column) {
        if (column == null || column.isBlank()) throw invalid("列值断言需要填写结果列名");
        for (Map.Entry<String, Object> entry : row.entrySet()) {
            if (entry.getKey().equalsIgnoreCase(column)) return entry.getValue();
        }
        throw invalid("SQL 结果中不存在列：" + column);
    }

    private static BusinessException invalid(String message) {
        return new BusinessException(ResultCode.BAD_REQUEST.getCode(), message);
    }

    public record Evaluation(boolean passed, String message) {
    }

    private record AssertionOutcome(boolean passed, String description) {
    }
}
