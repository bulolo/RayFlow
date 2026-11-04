package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.rayflow.server.mapper.AuditLogConfigMapper;
import com.rayflow.server.mapper.AuditLogRecordMapper;
import com.rayflow.server.model.entity.AuditLogConfig;
import com.rayflow.server.model.entity.AuditLogRecord;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.audit.AuditLogSettingsRequest;
import com.rayflow.server.model.response.audit.AuditLogRecordResponse;
import com.rayflow.server.model.response.audit.AuditLogSettingsResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDateTime;
import java.util.List;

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
        String path = request.getRequestURI();
        String apiPrefix = request.getContextPath() + "/api/";
        if (path.startsWith(apiPrefix + "platform/") || path.startsWith(apiPrefix + "auth/")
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
            if (!isEnabled(tenant.getId())) return null;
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
        User user = tenantAccessService.requireCurrentUser();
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

        String action = Boolean.TRUE.equals(request.getEnabled()) ? "启用审计日志" : "停用审计日志";
        persist(tenant.getId(), user.getId(), actorName(user), action + "（保留 " + request.getRetentionDays() + " 天）",
                "PUT", "/api/audit-logs/settings", null, null, "SUCCESS", 200);
        return currentSettings();
    }

    public IPage<AuditLogRecordResponse> pageCurrentTenantRecords(
            Page<AuditLogRecord> page, String keyword, String outcome) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        LambdaQueryWrapper<AuditLogRecord> query = new LambdaQueryWrapper<AuditLogRecord>()
                .eq(AuditLogRecord::getTenantId, tenantId)
                .eq(StringUtils.hasText(outcome), AuditLogRecord::getOutcome, trim(outcome))
                .and(StringUtils.hasText(keyword), condition -> condition
                        .like(AuditLogRecord::getActorName, trim(keyword))
                        .or().like(AuditLogRecord::getOperation, trim(keyword))
                        .or().like(AuditLogRecord::getRequestPath, trim(keyword))
                        .or().like(AuditLogRecord::getClientIp, trim(keyword)))
                .orderByDesc(AuditLogRecord::getCreatedAt)
                .orderByDesc(AuditLogRecord::getId);
        return recordMapper.selectPage(page, query).convert(AuditLogRecordResponse::from);
    }

    public void recordRequest(
            ActorContext actor, String operation, String method, String path,
            String clientIp, String userAgent, int statusCode) {
        if (actor == null) return;
        String outcome = statusCode < 400 ? "SUCCESS" : "FAILED";
        persist(actor.tenantId(), actor.actorId(), actor.actorName(), operation, method, path,
                clientIp, userAgent, outcome, statusCode);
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
                         String outcome, int statusCode) {
        AuditLogRecord record = new AuditLogRecord();
        record.setTenantId(tenantId);
        record.setActorId(actorId);
        record.setActorName(limit(actorName, 128));
        record.setOperation(limit(operation, 256));
        record.setHttpMethod(limit(method, 12));
        record.setRequestPath(limit(path, 512));
        record.setClientIp(limit(clientIp, 64));
        record.setUserAgent(limit(userAgent, 512));
        record.setOutcome(outcome);
        record.setStatusCode(statusCode);
        recordMapper.insert(record);
    }

    private static String actorName(User user) {
        return StringUtils.hasText(user.getNickname()) ? user.getNickname() : user.getUsername();
    }

    private static String trim(String value) {
        return value == null ? null : value.trim();
    }

    private static String limit(String value, int maxLength) {
        if (value == null) return "-";
        return value.length() <= maxLength ? value : value.substring(0, maxLength);
    }
}
