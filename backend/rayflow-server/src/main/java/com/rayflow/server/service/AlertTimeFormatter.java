package com.rayflow.server.service;

import com.rayflow.server.config.properties.RayflowCoreProperties;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;

@Component
public class AlertTimeFormatter {
    private static final DateTimeFormatter FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss XXX '['VV']'");

    private final ZoneId zone;

    public AlertTimeFormatter(RayflowCoreProperties properties) {
        zone = StringUtils.hasText(properties.timezone())
                ? ZoneId.of(properties.timezone().trim()) : ZoneId.of("UTC");
    }

    public String format(LocalDateTime time) {
        // Execution timestamps are stored in UTC, independently of the configured display timezone.
        return time == null ? "-" : time.atZone(ZoneOffset.UTC).withZoneSameInstant(zone).format(FORMATTER);
    }
}
