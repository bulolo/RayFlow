package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;

@Service
public class SchedulerCronService {

    public LocalDateTime nextRunTime(String cron, LocalDateTime baseTime) {
        return nextRunTime(cron, baseTime, null);
    }

    public LocalDateTime nextRunTime(String cron, LocalDateTime baseTime, String timezone) {
        if (!StringUtils.hasText(cron)) {
            return null;
        }
        try {
            ZoneId systemZone = ZoneId.systemDefault();
            ZoneId scheduleZone = StringUtils.hasText(timezone) ? ZoneId.of(timezone.trim()) : systemZone;
            LocalDateTime baseLocalTime = baseTime == null ? LocalDateTime.now(systemZone) : baseTime;
            ZonedDateTime scheduleBaseTime = baseLocalTime.atZone(systemZone).withZoneSameInstant(scheduleZone);
            ZonedDateTime next = CronExpression.parse(normalize(cron)).next(scheduleBaseTime);
            return next == null ? null : next.withZoneSameInstant(systemZone).toLocalDateTime();
        } catch (IllegalArgumentException ex) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Cron 表达式格式不合法: " + cron);
        } catch (java.time.DateTimeException ex) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Cron 时区不合法: " + timezone);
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
