package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.JobExecutionMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.model.enums.JobStatus;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JobVersionServiceTest {

    @BeforeAll
    static void initializeMybatisMetadata() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, Job.class);
        TableInfoHelper.initTableInfo(assistant, JobVersion.class);
        TableInfoHelper.initTableInfo(assistant, JobExecution.class);
    }

    @Test
    void rebuildsManagedK8sSqlRunnerArgsAfterCopyOrRename() {
        String oldName = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("source-job".getBytes(StandardCharsets.UTF_8));
        String newName = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("copied-job".getBytes(StandardCharsets.UTF_8));
        Job job = new Job();
        job.setJobName("copied-job");
        job.setParallelism(4);
        job.setRuntimeMode("STREAMING");
        job.setArgs("--sql-file /old/job.sql --job-name-base64 " + oldName
                + " --parallelism 1 --runtime-mode BATCH --custom-option custom-value");

        String args = JobVersionService.buildK8sSqlRunnerArgs(job);

        assertEquals("--sql-file " + FlinkJobImagePublisher.SQL_FILE_PATH
                + " --job-name-base64 " + newName
                + " --parallelism 4 --runtime-mode STREAMING --custom-option custom-value", args);
        assertFalse(args.contains(oldName));
    }

    @Test
    void preservesUnmanagedArgumentsContainingSqlFileText() {
        Job job = new Job();
        job.setJobName("sql-job");
        job.setArgs("--custom-option --sql-file-suffix");

        String args = JobVersionService.buildK8sSqlRunnerArgs(job);

        assertTrue(args.endsWith("--custom-option --sql-file-suffix"));
    }

    @Test
    void recipientChangesRequirePublishingWhileLegacyEmptyRecipientsRemainEqual() {
        Job current = new Job();
        Job snapshot = new Job();
        snapshot.setAlertRecipients(null);
        assertTrue(JobVersionService.samePublishDefinition(current, snapshot));
        current.setAlertRecipients("owner-a,owner-b");
        assertFalse(JobVersionService.samePublishDefinition(current, snapshot));
        snapshot.setAlertRecipients("owner-b，owner-a");
        assertTrue(JobVersionService.samePublishDefinition(current, snapshot));
    }

    @Test
    void treatsSavepointPathAsRuntimeChoiceInsteadOfPublishedDefinition() {
        Job current = new Job();
        current.setSavepointPath("s3://bucket/savepoints/savepoint-new");
        Job snapshot = new Job();
        snapshot.setSavepointPath("s3://bucket/savepoints/savepoint-old");

        assertTrue(JobVersionService.samePublishDefinition(current, snapshot));
    }

    @Test
    void treatsDocumentationAndOrganizationFieldsAsMetadata() {
        Job current = new Job();
        current.setJobGroup("production");
        current.setDescription("new description");
        current.setJobTags("critical,streaming");
        current.setDocUrl("https://docs.example.com/jobs/orders");
        Job snapshot = new Job();
        snapshot.setJobGroup("development");
        snapshot.setDescription("old description");
        snapshot.setJobTags("streaming");
        snapshot.setDocUrl(null);

        assertTrue(JobVersionService.samePublishDefinition(current, snapshot));
    }

    @Test
    void treatsJobNameAsPublishedRuntimeDefinition() {
        Job current = new Job();
        current.setJobName("orders-v2");
        Job snapshot = new Job();
        snapshot.setJobName("orders");

        assertFalse(JobVersionService.samePublishDefinition(current, snapshot));
    }

    @Test
    void pinsPublishedImageToDigestWithoutKeepingMutableTag() {
        assertEquals(
                "registry.example.com/rayflow/flink-job-91@sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
                JobVersionService.immutableImageReference(
                        "registry.example.com/rayflow/flink-job-91:v1-b-ac0c12209f0c",
                        "sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"));
    }

    @Test
    void fallsBackToUniqueTagWhenWorkerDoesNotReturnValidDigest() {
        String image = "registry.example.com/rayflow/flink-job-91:v1-b-ac0c12209f0c";

        assertEquals(image, JobVersionService.immutableImageReference(image, null));
        assertEquals(image, JobVersionService.immutableImageReference(image, "invalid"));
    }

    @Test
    void acceptsLegacyWorkerDigestContainingFullImageReference() {
        assertEquals(
                "registry.example.com/rayflow/flink-job-91@sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
                JobVersionService.immutableImageReference(
                        "registry.example.com/rayflow/flink-job-91:v1-b-ac0c12209f0c",
                        "registry.example.com/rayflow/flink-job-91:v1@sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"));
    }

    @Test
    void refusesToDeleteTheCurrentlyRunningVersion() {
        JobMapper jobMapper = mock(JobMapper.class);
        JobVersionMapper versionMapper = mock(JobVersionMapper.class);
        JobExecutionMapper executionMapper = mock(JobExecutionMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ImageRegistryConfigService registryService = mock(ImageRegistryConfigService.class);
        JobVersionService service = new JobVersionService(
                jobMapper,
                versionMapper,
                executionMapper,
                tenantAccessService,
                mock(SystemDefaultsService.class),
                mock(FlinkJobImagePublisher.class),
                registryService,
                mock(UserService.class),
                new ObjectMapper(),
                mock(FlinkUdfBuildService.class),
                mock(VariableService.class));
        Job job = new Job();
        job.setId(91L);
        job.setTenantId(7L);
        job.setStatus(JobStatus.RUNNING.value());
        job.setCurrentExecutionId(700L);
        JobVersion version = new JobVersion();
        version.setId(133L);
        version.setJobId(91L);
        version.setTenantId(7L);
        JobExecution execution = new JobExecution();
        execution.setVersionId(133L);
        execution.setStatus(FlinkExecutionStatus.RUNNING.value());

        when(tenantAccessService.requireCurrentTenantId()).thenReturn(7L);
        when(jobMapper.selectOne(any())).thenReturn(job);
        when(versionMapper.selectOne(any())).thenReturn(version);
        when(executionMapper.selectOne(any())).thenReturn(execution);

        assertThrows(BusinessException.class, () -> service.deleteVersion(91L, 133L));
        verify(registryService, never()).deletePublishedImage(any(), any(), any());
    }
}
