package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.response.job.JobExportDocument;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class JobMigrationTargetServiceTest {
    private final JobMapper mapper = mock(JobMapper.class);
    private final JobService jobs = mock(JobService.class);
    private final TenantAccessService access = mock(TenantAccessService.class);
    private final WorkspacePermissionService permissions = mock(WorkspacePermissionService.class);
    private final JobMigrationTargetService service = new JobMigrationTargetService(mapper, jobs, access, permissions);

    @Test
    void sqlOnlyPreservesEveryTargetFieldExceptContent() {
        when(access.requireCurrentTenantId()).thenReturn(7L);
        Job target = target();
        when(jobs.getRequiredForTenant(19L, 7L)).thenReturn(target);
        var source = definition("orders", "SQL");
        source.setParallelism(99);
        source.setFlinkConfig("{\"source\":true}");
        var result = service.updateSql(List.of(source, definition("new-job", "SQL")), Map.of("orders", 19L));
        ArgumentCaptor<Job> update = ArgumentCaptor.forClass(Job.class);
        verify(jobs).updateJob(eq(19L), update.capture());
        assertThat(update.getValue()).usingRecursiveComparison().ignoringFields("content").isEqualTo(target);
        assertThat(update.getValue().getContent()).isEqualTo("SELECT 2");
        assertThat(target.getContent()).isEqualTo("SELECT 1");
        assertThat(result.getImportedCount()).isEqualTo(1);
        verify(jobs, never()).createJob(any());
    }

    @Test
    void findsExistingTargetAndLeavesMissingJobsForCreation() {
        when(access.requireCurrentTenantId()).thenReturn(7L);
        when(mapper.selectOne(any())).thenReturn(target()).thenReturn(null);
        assertThat(service.findExistingJobs(List.of(definition("orders", "SQL"), definition("new-job", "SQL"))))
                .containsExactlyEntriesOf(Map.of("orders", 19L));
        verify(permissions).requireJobPermission("SQL", "update");
    }

    @Test
    void rejectsMismatchedDirectoryOrType() {
        when(mapper.selectOne(any())).thenReturn(target());
        var wrongGroup = definition("orders", "SQL");
        wrongGroup.setJobGroup("another-group");
        assertThatThrownBy(() -> service.findExistingJobs(List.of(wrongGroup))).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> service.findExistingJobs(List.of(definition("orders", "JAR"))))
                .isInstanceOf(BusinessException.class);
        verifyNoInteractions(jobs);
    }

    @Test
    void sqlOnlyRejectsJarAndEmptySql() {
        assertThatThrownBy(() -> service.updateSql(List.of(definition("orders", "JAR")), Map.of("orders", 19L)))
                .isInstanceOf(BusinessException.class);
        var empty = definition("orders", "SQL");
        empty.setContent(" ");
        assertThatThrownBy(() -> service.updateSql(List.of(empty), Map.of("orders", 19L)))
                .isInstanceOf(BusinessException.class);
        verifyNoInteractions(jobs);
    }

    private static JobExportDocument.JobDefinition definition(String name, String type) {
        return JobExportDocument.JobDefinition.builder().jobName(name).jobGroup("/ods/")
                .jobType(type).content("SELECT 2").build();
    }

    private static Job target() {
        Job job = new Job();
        job.setId(19L); job.setTenantId(7L); job.setJobName("orders"); job.setJobGroup("ods");
        job.setJobType("SQL"); job.setContent("SELECT 1"); job.setClusterId(30L);
        job.setParallelism(8); job.setRuntimeMode("STREAMING"); job.setExecutionMode("k8s-application");
        job.setFlinkConfig("{\"target\":true}"); job.setJobManagerMemory("2g"); job.setTaskManagerMemory("4g");
        job.setDependencyRefs("12,13"); job.setAlertChannelId(40L); job.setAlertRule("FAILED");
        job.setJobTags("prod"); job.setStatus("RUNNING"); job.setPublishStatus("PUBLISHED");
        job.setCurrentExecutionId(50L); job.setApplicationImage("prod:v1");
        return job;
    }
}
