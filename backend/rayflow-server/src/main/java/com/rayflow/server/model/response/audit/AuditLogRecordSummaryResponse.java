package com.rayflow.server.model.response.audit;

import com.rayflow.server.model.audit.AuditLogResourceLabels;
import com.rayflow.server.model.entity.AuditLogRecord;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class AuditLogRecordSummaryResponse {
    private Long id;
    private Long actorId;
    private String actorName;
    private String operation;
    private String resourceType;
    private String resourceId;
    private String resourceName;
    private String httpMethod;
    private String requestPath;
    private String clientIp;
    private String userAgent;
    private String outcome;
    private Integer statusCode;
    private LocalDateTime createdAt;

    public static AuditLogRecordSummaryResponse from(AuditLogRecord record) {
        return AuditLogRecordSummaryResponse.builder()
                .id(record.getId())
                .actorId(record.getActorId())
                .actorName(record.getActorName())
                .operation(record.getOperation())
                .resourceType(AuditLogResourceLabels.resolve(record.getRequestPath(), record.getResourceType()))
                .resourceId(record.getResourceId())
                .resourceName(record.getResourceName())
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
