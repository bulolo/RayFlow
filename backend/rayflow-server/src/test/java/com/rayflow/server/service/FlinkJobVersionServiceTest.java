package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.FlinkJobExecutionMapper;
import com.rayflow.server.mapper.FlinkJobMapper;
import com.rayflow.server.mapper.FlinkJobVersionMapper;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJobExecution;
import com.rayflow.server.model.entity.FlinkJobVersion;
import com.rayflow.server.model.enums.FlinkExecutionStatus;
import com.rayflow.server.model.enums.FlinkJobStatus;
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

class FlinkJobVersionServiceTest {

    @BeforeAll
    static void initializeMybatisMetadata() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, FlinkJob.class);
        TableInfoHelper.initTableInfo(assistant, FlinkJobVersion.class);
        TableInfoHelper.initTableInfo(assistant, FlinkJobExecution.class);
    }

    @Test
    void rebuildsManagedK8sSqlRunnerArgsAfterCopyOrRename() {
        String oldName = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("source-job".getBytes(StandardCharsets.UTF_8));
        String newName = Base64.getUrlEncoder().withoutPadding()
                .encodeToString("copied-job".getBytes(StandardCharsets.UTF_8));
        FlinkJob job = new FlinkJob();
        job.setJobName("copied-job");
        job.setParallelism(4);
        job.setRuntimeMode("STREAMING");
        job.setArgs("--sql-file /old/job.sql --job-name-base64 " + oldName
                + " --parallelism 1 --runtime-mode BATCH --custom-option custom-value");

        String args = FlinkJobVersionService.buildK8sSqlRunnerArgs(job);

        assertEquals("--sql-file " + FlinkJobImagePublisher.SQL_FILE_PATH
                + " --job-name-base64 " + newName
                + " --parallelism 4 --runtime-mode STREAMING --custom-option custom-value", args);
        assertFalse(args.contains(oldName));
    }

    @Test
    void preservesUnmanagedArgumentsContainingSqlFileText() {
        FlinkJob job = new FlinkJob();
        job.setJobName("sql-job");
        job.setArgs("--custom-option --sql-file-suffix");

        String args = FlinkJobVersionService.buildK8sSqlRunnerArgs(job);

        assertTrue(args.endsWith("--custom-option --sql-file-suffix"));
    }

    @Test
    void treatsSavepointPathAsRuntimeChoiceInsteadOfPublishedDefinition() {
        FlinkJob current = new FlinkJob();
        current.setSavepointPath("s3://bucket/savepoints/savepoint-new");
        FlinkJob snapshot = new FlinkJob();
        snapshot.setSavepointPath("s3://bucket/savepoints/savepoint-old");

        assertTrue(FlinkJobVersionService.samePublishDefinition(current, snapshot));
    }

    @Test
    void treatsDocumentationAndOrganizationFieldsAsMetadata() {
        FlinkJob current = new FlinkJob();
        current.setJobGroup("production");
        current.setDescription("new description");
        current.setJobTags("critical,streaming");
        current.setDocUrl("https://docs.example.com/jobs/orders");
        FlinkJob snapshot = new FlinkJob();
        snapshot.setJobGroup("development");
        snapshot.setDescription("old description");
        snapshot.setJobTags("streaming");
        snapshot.setDocUrl(null);

        assertTrue(FlinkJobVersionService.samePublishDefinition(current, snapshot));
    }

    @Test
    void treatsJobNameAsPublishedRuntimeDefinition() {
        FlinkJob current = new FlinkJob();
        current.setJobName("orders-v2");
        FlinkJob snapshot = new FlinkJob();
        snapshot.setJobName("orders");

        assertFalse(FlinkJobVersionService.samePublishDefinition(current, snapshot));
    }

    @Test
    void pinsPublishedImageToDigestWithoutKeepingMutableTag() {
        assertEquals(
                "registry.example.com/rayflow/flink-job-91@sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
                FlinkJobVersionService.immutableImageReference(
                        "registry.example.com/rayflow/flink-job-91:v1-b-ac0c12209f0c",
                        "sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"));
    }

    @Test
    void fallsBackToUniqueTagWhenWorkerDoesNotReturnValidDigest() {
        String image = "registry.example.com/rayflow/flink-job-91:v1-b-ac0c12209f0c";

        assertEquals(image, FlinkJobVersionService.immutableImageReference(image, null));
        assertEquals(image, FlinkJobVersionService.immutableImageReference(image, "invalid"));
    }

    @Test
    void acceptsLegacyWorkerDigestContainingFullImageReference() {
        assertEquals(
                "registry.example.com/rayflow/flink-job-91@sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd",
                FlinkJobVersionService.immutableImageReference(
                        "registry.example.com/rayflow/flink-job-91:v1-b-ac0c12209f0c",
                        "registry.example.com/rayflow/flink-job-91:v1@sha256:abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd"));
    }

    @Test
    void legacySnapshotInheritsProjectContextWithoutRequiringProjectField() {
        FlinkJobVersionService service = new FlinkJobVersionService(
                mock(FlinkJobMapper.class),
                mock(FlinkJobVersionMapper.class),
                mock(FlinkJobExecutionMapper.class),
                mock(TenantAccessService.class),
                mock(SystemDefaultsService.class),
                mock(FlinkJobImagePublisher.class),
                mock(ImageRegistryConfigService.class),
                mock(UserService.class),
                new ObjectMapper());
        FlinkJob current = new FlinkJob();
        current.setId(91L);
        current.setTenantId(7L);
        current.setProjectId(13L);
        current.setCreatedBy(5L);
        FlinkJobVersion legacy = new FlinkJobVersion();
        legacy.setSnapshotJson("{\"jobName\":\"legacy-shell\",\"jobType\":\"SHELL\",\"content\":\"echo ok\"}");

        FlinkJob restored = service.readSnapshot(legacy, current);

        assertEquals(91L, restored.getId());
        assertEquals(7L, restored.getTenantId());
        assertEquals(13L, restored.getProjectId());
        assertEquals("legacy-shell", restored.getJobName());
    }

    @Test
    void refusesToDeleteTheCurrentlyRunningVersion() {
        FlinkJobMapper jobMapper = mock(FlinkJobMapper.class);
        FlinkJobVersionMapper versionMapper = mock(FlinkJobVersionMapper.class);
        FlinkJobExecutionMapper executionMapper = mock(FlinkJobExecutionMapper.class);
        TenantAccessService tenantAccessService = mock(TenantAccessService.class);
        ImageRegistryConfigService registryService = mock(ImageRegistryConfigService.class);
        FlinkJobVersionService service = new FlinkJobVersionService(
                jobMapper,
                versionMapper,
                executionMapper,
                tenantAccessService,
                mock(SystemDefaultsService.class),
                mock(FlinkJobImagePublisher.class),
                registryService,
                mock(UserService.class),
                new ObjectMapper());
        FlinkJob job = new FlinkJob();
        job.setId(91L);
        job.setTenantId(7L);
        job.setStatus(FlinkJobStatus.RUNNING.value());
        job.setCurrentExecutionId(700L);
        FlinkJobVersion version = new FlinkJobVersion();
        version.setId(133L);
        version.setJobId(91L);
        version.setTenantId(7L);
        FlinkJobExecution execution = new FlinkJobExecution();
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
