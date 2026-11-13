package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;

import java.util.Arrays;
import java.util.List;

public final class JobAlertRecipients {
    private JobAlertRecipients() {}

    public static List<String> parse(String value) {
        if (value == null || value.isBlank()) return List.of();
        List<String> ids = Arrays.stream(value.split("[,，;；\\s]+"))
                .filter(id -> !id.isBlank())
                .map(id -> id.startsWith("@") ? id.substring(1) : id)
                .distinct().toList();
        if (value.length() > 2048 || ids.size() > 50
                || ids.stream().anyMatch(id -> !id.matches("[A-Za-z0-9_.+@-]{1,128}")
                    || "all".equalsIgnoreCase(id) || "@all".equalsIgnoreCase(id))) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "@ 谁请填写有效的用户 ID 或手机号，最多 50 人，使用逗号分隔");
        }
        return ids;
    }

    static String normalize(String value) {
        return String.join(",", parse(value));
    }
}
