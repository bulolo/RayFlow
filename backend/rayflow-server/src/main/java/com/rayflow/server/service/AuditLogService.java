package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.AuditLogConfigMapper;
import com.rayflow.server.mapper.AuditLogRecordMapper;
import com.rayflow.server.model.audit.AuditLogResourceLabels;
import com.rayflow.server.model.entity.AuditLogConfig;
import com.rayflow.server.model.entity.AuditLogRecord;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.audit.AuditLogSettingsRequest;
import com.rayflow.server.model.response.audit.AuditLogRecordResponse;
import com.rayflow.server.model.response.audit.AuditLogRecordSummaryResponse;
import com.rayflow.server.model.response.audit.AuditLogSettingsResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Slf4j
@Service
@RequiredArgsConstructor
public class AuditLogService {
    public static final int DEFAULT_RETENTION_DAYS = 180;

    public record ActorContext(Long tenantId, Long actorId, String actorName) {
    }

    private final AuditLogConfigMapper configMapper;
    private final AuditLogRecordMapper recordMapper;
    private final TenantAccessService tenantAccessService;
    private final OpenApiService openApiService;

    public ActorContext captureActor(HttpServletRequest request) {
        return captureActor(request, false);
    }

    public ActorContext captureActor(HttpServletRequest request, boolean includeWhenDisabled) {
        String path = request.getRequestURI();
        String apiPrefix = request.getContextPath() + "/api/";
        if (path.startsWith(apiPrefix + "platform/") || path.equals(apiPrefix + "auth/login")
                || path.equals(apiPrefix + "health")) {
            return null;
        }
        if (path.startsWith(request.getContextPath() + "/api/open/v1/")) {
            try {
                OpenApiService.AuditActor actor = openApiService.resolveAuditActor(request.getHeader("X-RayFlow-API-Key"));
                return actor == null || !isEnabled(actor.tenantId())
                        ? null : new ActorContext(actor.tenantId(), actor.userId(), actor.actorName());
            } catch (RuntimeException ignored) {
                // A logging lookup must never block the workspace operation itself.
                return null;
            }
        }
        try {
            Tenant tenant = tenantAccessService.requireCurrentTenant();
            if (!includeWhenDisabled && !isEnabled(tenant.getId())) return null;
            User user = tenantAccessService.requireCurrentUser();
            String actorName = StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
            return new ActorContext(tenant.getId(), user.getId(), actorName);
        } catch (RuntimeException ignored) {
            // Platform and public APIs do not have a workspace actor context.
            return null;
        }
    }

    public boolean isEnabled(Long tenantId) {
        AuditLogConfig config = tenantId == null ? null : configMapper.selectById(tenantId);
        return config != null && Boolean.TRUE.equals(config.getEnabled());
    }

    public AuditLogSettingsResponse currentSettings() {
        Tenant tenant = tenantAccessService.requireCurrentTenant();
        AuditLogConfig config = configMapper.selectById(tenant.getId());
        long count = recordMapper.selectCount(new LambdaQueryWrapper<AuditLogRecord>()
                .eq(AuditLogRecord::getTenantId, tenant.getId()));
        return AuditLogSettingsResponse.builder()
                .tenantId(tenant.getId())
                .workspaceName(tenant.getTenantName())
                .workspaceSlug(tenant.getTenantSlug())
                .enabled(config != null && Boolean.TRUE.equals(config.getEnabled()))
                .retentionDays(config == null || config.getRetentionDays() == null
                        ? DEFAULT_RETENTION_DAYS : config.getRetentionDays())
                .recordCount(count)
                .build();
    }

    @Transactional
    public AuditLogSettingsResponse updateSettings(AuditLogSettingsRequest request) {
        Tenant tenant = tenantAccessService.requireCurrentTenant();
        AuditLogConfig config = configMapper.selectById(tenant.getId());
        boolean creating = config == null;
        if (creating) {
            config = new AuditLogConfig();
            config.setTenantId(tenant.getId());
        }
        config.setEnabled(request.getEnabled());
        config.setRetentionDays(request.getRetentionDays());
        if (creating) configMapper.insert(config);
        else configMapper.updateById(config);

        return currentSettings();
    }

    public IPage<AuditLogRecordSummaryResponse> pageCurrentTenantRecords(
            Page<AuditLogRecord> page, String keyword, String outcome, String actor,
            String resourceType, LocalDateTime fromUtc, LocalDateTime toUtcExclusive) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        String normalizedOutcome = StringUtils.hasText(outcome)
                ? trim(outcome).toUpperCase(Locale.ROOT) : null;
        String search = trim(keyword);
        LambdaQueryWrapper<AuditLogRecord> query = new LambdaQueryWrapper<AuditLogRecord>()
                .eq(AuditLogRecord::getTenantId, tenantId)
                .eq(StringUtils.hasText(outcome), AuditLogRecord::getOutcome, normalizedOutcome)
                .like(StringUtils.hasText(actor), AuditLogRecord::getActorName, trim(actor))
                .ge(fromUtc != null, AuditLogRecord::getCreatedAt, fromUtc)
                .lt(toUtcExclusive != null, AuditLogRecord::getCreatedAt, toUtcExclusive)
                .and(StringUtils.hasText(search), condition -> {
                    condition.like(AuditLogRecord::getActorName, search)
                            .or().like(AuditLogRecord::getOperation, search)
                            .or().like(AuditLogRecord::getResourceId, search)
                            .or().like(AuditLogRecord::getResourceName, search)
                            .or().like(AuditLogRecord::getFailureReason, search)
                            .or().like(AuditLogRecord::getRequestPath, search)
                            .or().like(AuditLogRecord::getClientIp, search);
                    filterResourceType(condition.or(), search, false);
                })
                .orderByDesc(AuditLogRecord::getCreatedAt)
                .orderByDesc(AuditLogRecord::getId);
        if (StringUtils.hasText(resourceType)) {
            filterResourceType(query, trim(resourceType), true);
        }
        return recordMapper.selectPage(page, query).convert(AuditLogRecordSummaryResponse::from);
    }

    private static void filterResourceType(LambdaQueryWrapper<AuditLogRecord> query, String resourceType, boolean exact) {
        // Match the same labels used by the list and detail responses, including older records.
        var sql = new StringBuilder("CASE");
        List<Object> arguments = new ArrayList<>();
        for (var route : AuditLogResourceLabels.routes()) {
            sql.append(" WHEN request_path ~ {").append(arguments.size()).append('}');
            arguments.add("^" + route.path().pattern() + "$");
            if (route.fallbackOnly()) sql.append(" AND NULLIF(BTRIM(resource_type), '') IS NULL");
            sql.append(" THEN {").append(arguments.size()).append('}');
            arguments.add(route.label());
        }
        sql.append(" ELSE resource_type END").append(exact ? " = {" : " LIKE {").append(arguments.size()).append('}');
        arguments.add(exact ? resourceType : "%" + resourceType + "%");
        query.apply(sql.toString(), arguments.toArray());
    }

    public AuditLogRecordResponse getCurrentTenantRecord(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        AuditLogRecord record = recordMapper.selectOne(new LambdaQueryWrapper<AuditLogRecord>()
                .eq(AuditLogRecord::getId, id)
                .eq(AuditLogRecord::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (record == null) throw new BusinessException(ResultCode.NOT_FOUND);
        return AuditLogRecordResponse.from(record);
    }

    public void recordRequest(
            ActorContext actor, String operation, String method, String path,
            String clientIp, String userAgent, int statusCode, AuditLogRequestDetails.Summary details,
            String failureReason) {
        if (actor == null) return;
        String outcome = statusCode < 400 && !StringUtils.hasText(failureReason) ? "SUCCESS" : "FAILED";
        persist(actor.tenantId(), actor.actorId(), actor.actorName(), operation, method, path,
                clientIp, userAgent, outcome, statusCode, details, failureReason);
    }

    @Scheduled(cron = "0 20 2 * * *")
    public void purgeExpiredRecords() {
        List<AuditLogConfig> configs = configMapper.selectList(new LambdaQueryWrapper<>());
        LocalDateTime now = LocalDateTime.now();
        for (AuditLogConfig config : configs) {
            int retentionDays = config.getRetentionDays() == null
                    ? DEFAULT_RETENTION_DAYS : Math.max(30, config.getRetentionDays());
            recordMapper.delete(new LambdaQueryWrapper<AuditLogRecord>()
                    .eq(AuditLogRecord::getTenantId, config.getTenantId())
                    .lt(AuditLogRecord::getCreatedAt, now.minusDays(retentionDays)));
        }
    }

    private void persist(Long tenantId, Long actorId, String actorName, String operation,
                         String method, String path, String clientIp, String userAgent,
                         String outcome, int statusCode, AuditLogRequestDetails.Summary details,
                         String failureReason) {
        AuditLogRecord record = new AuditLogRecord();
        record.setTenantId(tenantId);
        record.setActorId(actorId);
        record.setActorName(limit(actorName, 128));
        record.setOperation(limit(operation, 256));
        if (details != null) {
            record.setResourceType(optionalLimit(details.resourceType(), 96));
            record.setResourceId(optionalLimit(details.resourceId(), 128));
            record.setResourceName(optionalLimit(details.resourceName(), 256));
            record.setParameters(optionalLimit(details.parameters(), AuditLogRequestDetails.MAX_SERIALIZED_LENGTH));
        }
        record.setHttpMethod(limit(method, 12));
        record.setRequestPath(limit(path, 512));
        record.setClientIp(limit(clientIp, 64));
        record.setUserAgent(limit(userAgent, 512));
        record.setOutcome(outcome);
        record.setStatusCode(statusCode);
        if ("FAILED".equals(outcome) && StringUtils.hasText(failureReason)) {
            record.setFailureReason(limit(sanitizeFailureReason(failureReason), 1000));
        }
        recordMapper.insert(record);
    }

    private static String trim(String value) {
        return value == null ? null : value.trim();
    }

    private static String limit(String value, int maxLength) {
        if (value == null) return "-";
        return value.length() <= maxLength ? value : value.substring(0, maxLength);
    }

    private static String optionalLimit(String value, int maxLength) {
        return value == null ? null : limit(value, maxLength);
    }

    private static String sanitizeFailureReason(String value) {
        return AuditLogRequestDetails.sanitizeText(value.replaceAll("[\\r\\n\\t]+", " ").trim());
    }
}
