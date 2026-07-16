package com.rayflow.server.service;

import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.Tenant;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FlinkJobAlertServiceTest {

    private final NotificationChannelService notificationChannelService = mock(NotificationChannelService.class);
    private final TenantService tenantService = mock(TenantService.class);
    private final FlinkJobAlertService service = new FlinkJobAlertService(notificationChannelService, tenantService);

    @Test
    void sendsToConfiguredChannelWhenRuleMatches() {
        FlinkJob job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FAILED,CANCELED");

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1", "boom");

        verify(notificationChannelService).sendAlert(eq(12L), contains("运行失败告警"), contains("boom"));
        verify(notificationChannelService, never()).sendAlertForTenant(eq(7L), contains("运行失败告警"), contains("boom"));
    }

    @Test
    void skipsConfiguredChannelWhenRuleDoesNotMatch() {
        FlinkJob job = job();
        job.setAlertChannelId(12L);
        job.setAlertRule("FINISHED");

        service.notifyStatusChange(job, "RUNNING", "FAILED", "flink-1");

        verify(notificationChannelService, never()).sendAlert(eq(12L), contains("运行失败告警"), contains("作业 ID"));
        verify(notificationChannelService, never()).sendAlertForTenant(eq(7L), contains("运行失败告警"), contains("作业 ID"));
    }

    @Test
    void fallsBackToTenantFailureAlertWhenNoJobChannelConfigured() {
        Tenant tenant = new Tenant();
        tenant.setId(7L);
        tenant.setFailureAlertEnabled(true);
        when(tenantService.getRequiredById(7L)).thenReturn(tenant);

        service.notifyStatusChange(job(), "SUBMITTING", "FAILED", null);

        verify(notificationChannelService).sendAlertForTenant(eq(7L), contains("运行失败告警"), contains("作业 ID"));
    }

    @Test
    void respectsTenantFailureAlertSwitch() {
        Tenant tenant = new Tenant();
        tenant.setId(7L);
        tenant.setFailureAlertEnabled(false);
        when(tenantService.getRequiredById(7L)).thenReturn(tenant);

        service.notifyStatusChange(job(), "SUBMITTING", "FAILED", null);

        verify(notificationChannelService, never()).sendAlertForTenant(eq(7L), contains("运行失败告警"), contains("作业 ID"));
    }

    private static FlinkJob job() {
        FlinkJob job = new FlinkJob();
        job.setId(99L);
        job.setTenantId(7L);
        job.setJobName("orders");
        return job;
    }
}
