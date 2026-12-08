package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.rayflow.server.mapper.AuditLogConfigMapper;
import com.rayflow.server.mapper.AuditLogRecordMapper;
import com.rayflow.server.model.entity.AuditLogConfig;
import com.rayflow.server.model.entity.AuditLogRecord;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.audit.AuditLogSettingsRequest;
import org.junit.jupiter.api.Test;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AuditLogServiceTest {
    private final AuditLogConfigMapper configMapper = mock(AuditLogConfigMapper.class);
    private final AuditLogRecordMapper recordMapper = mock(AuditLogRecordMapper.class);
    private final TenantAccessService tenantAccessService = mock(TenantAccessService.class);
    private final OpenApiService openApiService = mock(OpenApiService.class);
    private final AuditLogService service = new AuditLogService(
            configMapper, recordMapper, tenantAccessService, openApiService);

    @Test
    void capturesWorkspaceActorOnlyWhenAuditIsEnabled() {
        Tenant tenant = tenant();
        User user = user();
        when(tenantAccessService.requireCurrentTenant()).thenReturn(tenant);
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(configMapper.selectById(7L)).thenReturn(config(true));

        var request = mock(jakarta.servlet.http.HttpServletRequest.class);
        when(request.getRequestURI()).thenReturn("/api/jobs/12:publish");
        when(request.getContextPath()).thenReturn("");
        var actor = service.captureActor(request);

        assertEquals(7L, actor.tenantId());
        assertEquals(42L, actor.actorId());
        assertEquals("Admin", actor.actorName());
    }

    @Test
    void doesNotCaptureDisabledWorkspace() {
        when(tenantAccessService.requireCurrentTenant()).thenReturn(tenant());
        when(configMapper.selectById(7L)).thenReturn(config(false));
        var request = mock(jakarta.servlet.http.HttpServletRequest.class);
        when(request.getRequestURI()).thenReturn("/api/jobs/12:publish");
        when(request.getContextPath()).thenReturn("");

        assertEquals(null, service.captureActor(request));
        verify(tenantAccessService, never()).requireCurrentUser();
    }

    @Test
    void persistsRequestOutcomeWithoutRequestBody() {
        var actor = new AuditLogService.ActorContext(7L, 42L, "Admin");

        service.recordRequest(actor, "发布作业", "POST", "/api/jobs/12:publish", "10.0.0.5", "Browser", 403,
                new AuditLogRequestDetails.Summary("{\"body\":{\"jobName\":\"job-a\"}}", "Flink 作业", "12", "job-a"),
                "没有权限 token=top-secret user=test@example.com");

        ArgumentCaptor<AuditLogRecord> captor = ArgumentCaptor.forClass(AuditLogRecord.class);
        verify(recordMapper).insert(captor.capture());
        AuditLogRecord record = captor.getValue();
        assertEquals(7L, record.getTenantId());
        assertEquals("发布作业", record.getOperation());
        assertEquals("/api/jobs/12:publish", record.getRequestPath());
        assertEquals("FAILED", record.getOutcome());
        assertEquals(403, record.getStatusCode());
        assertEquals("Browser", record.getUserAgent());
        assertEquals("job-a", record.getResourceName());
        assertEquals("Flink 作业", record.getResourceType());
        assertEquals("{\"body\":{\"jobName\":\"job-a\"}}", record.getParameters());
        assertEquals("没有权限 token=[已脱敏] user=[邮箱已脱敏]", record.getFailureReason());
    }

    @Test
    void updatesSettingsWithoutWritingASecondAuditRecord() {
        Tenant tenant = tenant();
        User user = user();
        AuditLogConfig stored = config(false);
        stored.setRetentionDays(30);
        when(tenantAccessService.requireCurrentTenant()).thenReturn(tenant);
        when(tenantAccessService.requireCurrentUser()).thenReturn(user);
        when(configMapper.selectById(7L)).thenReturn(null, stored);
        when(recordMapper.selectCount(any(Wrapper.class))).thenReturn(0L);
        AuditLogSettingsRequest request = new AuditLogSettingsRequest();
        request.setEnabled(false);
        request.setRetentionDays(30);

        var response = service.updateSettings(request);

        verify(configMapper).insert(any(AuditLogConfig.class));
        verify(recordMapper, never()).insert(any(AuditLogRecord.class));
        assertFalse(response.getEnabled());
        assertEquals(30, response.getRetentionDays());
    }

    @Test
    @SuppressWarnings({"rawtypes", "unchecked"})
    void resourceTypeFilterIncludesTheNormalizedLabelsOfOlderRecords() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "audit"), AuditLogRecord.class);
        when(tenantAccessService.requireCurrentTenantId()).thenReturn(7L);
        when(recordMapper.selectPage(any(Page.class), any(Wrapper.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.pageCurrentTenantRecords(new Page<>(1, 20), "作业目录", null, null, "作业目录", null, null);

        var capture = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        verify(recordMapper).selectPage(any(Page.class), capture.capture());
        var wrapper = capture.getValue();
        String sql = wrapper.getSqlSegment();
        assertTrue(sql.contains("request_path ~"));
        assertTrue(sql.contains("ELSE resource_type END ="));
        assertTrue(sql.contains("ELSE resource_type END LIKE"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("^(.*/)?api/jobs/groups(:move)?/?$"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("作业目录"));
        assertTrue(wrapper.getParamNameValuePairs().containsValue("%作业目录%"));
    }

    private static Tenant tenant() {
        Tenant tenant = new Tenant();
        tenant.setId(7L);
        tenant.setTenantName("Workspace");
        tenant.setTenantSlug("workspace");
        return tenant;
    }

    private static User user() {
        User user = new User();
        user.setId(42L);
        user.setUsername("admin");
        user.setNickname("Admin");
        return user;
    }

    private static AuditLogConfig config(boolean enabled) {
        AuditLogConfig config = new AuditLogConfig();
        config.setTenantId(7L);
        config.setEnabled(enabled);
        config.setRetentionDays(180);
        return config;
    }
}
