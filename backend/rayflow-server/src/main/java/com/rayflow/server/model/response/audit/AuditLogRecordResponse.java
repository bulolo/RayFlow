package com.rayflow.server.model.response.audit;

import com.rayflow.server.model.entity.AuditLogRecord;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class AuditLogRecordResponse {
    private Long id;
    private Long actorId;
    private String actorName;
    private String operation;
    private String httpMethod;
    private String requestPath;
    private String clientIp;
    private String userAgent;
    private String outcome;
    private Integer statusCode;
    private LocalDateTime createdAt;

    public static AuditLogRecordResponse from(AuditLogRecord record) {
        return AuditLogRecordResponse.builder()
                .id(record.getId())
                .actorId(record.getActorId())
                .actorName(record.getActorName())
                .operation(record.getOperation())
                .httpMethod(record.getHttpMethod())
                .requestPath(record.getRequestPath())
                .clientIp(record.getClientIp())
                .userAgent(record.getUserAgent())
                .outcome(record.getOutcome())
                .statusCode(record.getStatusCode())
                .createdAt(record.getCreatedAt())
                .build();
    }
}
