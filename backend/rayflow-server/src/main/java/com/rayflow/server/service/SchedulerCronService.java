package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;

@Service
public class SchedulerCronService {

    public LocalDateTime nextRunTime(String cron, LocalDateTime baseTime) {
        if (!StringUtils.hasText(cron)) {
            return null;
        }
        try {
            return CronExpression.parse(normalize(cron)).next(baseTime == null ? LocalDateTime.now() : baseTime);
        } catch (IllegalArgumentException ex) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Cron 表达式格式不合法: " + cron);
        }
    }

    private static String normalize(String cron) {
        String[] fields = cron.trim().split("\\s+");
        if (fields.length == 5) {
            return "0 " + cron.trim();
        }
        if (fields.length == 7 && ("*".equals(fields[6]) || "?".equals(fields[6]))) {
            return String.join(" ", java.util.Arrays.copyOf(fields, 6));
        }
        return cron.trim();
    }
}
