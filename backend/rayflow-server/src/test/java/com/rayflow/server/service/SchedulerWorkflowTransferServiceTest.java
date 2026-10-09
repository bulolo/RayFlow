package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.mapper.*;
import com.rayflow.server.model.entity.*;
import com.rayflow.server.model.request.scheduler.*;
import com.rayflow.server.model.response.scheduler.*;
import jakarta.validation.Validation;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SchedulerWorkflowTransferServiceTest {
    private final SchedulerWorkflowService workflows = mock(SchedulerWorkflowService.class);
    private final SchedulerWorkflowDefinitionService definitions = mock(SchedulerWorkflowDefinitionService.class);
    private final TenantAccessService access = mock(TenantAccessService.class);
    private final JobMapper jobs = mock(JobMapper.class);
    private final NotificationChannelMapper channels = mock(NotificationChannelMapper.class);
    private final SchedulerWorkflowMapper workflowMapper = mock(SchedulerWorkflowMapper.class);
    private final NotificationChannelService channelService = mock(NotificationChannelService.class);
    private final JobService jobService = mock(JobService.class);
    private final SchedulerDefinitionValidator validator = new SchedulerDefinitionValidator(jobService, mock(ServerConnectionService.class));
    private final SchedulerWorkflowTransferService service = new SchedulerWorkflowTransferService(
            validator, workflows, definitions, access, jobs, channels, workflowMapper, channelService);

    @BeforeEach
    void setup() {
        for (var type : List.of(Job.class, NotificationChannel.class, SchedulerWorkflow.class)) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "test"), type);
        }
        when(access.requireCurrentTenantId()).thenReturn(7L);
        when(jobs.selectList(any(Wrapper.class))).thenReturn(List.of(targetJob()));
        when(channels.selectList(any(Wrapper.class))).thenReturn(List.of());
        when(workflowMapper.selectCount(any())).thenReturn(0L);
    }

    @Test
    void previewValidatesStructureWithoutResolvingSourceIdsAndScopesOptions() {
        var preview = service.preview(bundle());
        assertEquals(88L, preview.getJobs().get(0).id());
        verifyNoInteractions(jobService, workflows);
        var query = ArgumentCaptor.forClass(Wrapper.class);
        verify(jobs).selectList(query.capture());
        assertTrue(query.getValue().getSqlSegment().contains("tenant_id"));
    }

    @Test
    void rejectsCyclesDuplicateNormalizedKeysAndMissingBindings() {
        var bundle = bundle();
        var self = new SchedulerEdgeRequest(); self.setFromNodeKey("n1"); self.setToNodeKey("n1");
        bundle.getDefinition().setEdges(List.of(self));
        assertThrows(BusinessException.class, () -> service.preview(bundle));
        bundle.getDefinition().setEdges(List.of());
        var duplicate = new SchedulerNodeRequest(); duplicate.setNodeKey(" n1 ");
        bundle.getDefinition().setNodes(List.of(bundle.getDefinition().getNodes().get(0), duplicate));
        var duplicateBinding = new SchedulerWorkflowBundle.Binding();
        duplicateBinding.setNodeKey(" n1 "); duplicateBinding.setJobName("source"); duplicateBinding.setJobType("SQL");
        bundle.setBindings(List.of(bundle.getBindings().get(0), duplicateBinding));
        assertThrows(BusinessException.class, () -> service.preview(bundle));
        bundle.setBindings(List.of());
        assertThrows(BusinessException.class, () -> service.preview(bundle));
        verifyNoInteractions(jobs, workflows);
    }

    @Test
    void rejectsNullElementsAndAllowsEmptyDraftWithImmutableLists() {
        var bundle = bundle();
        bundle.getDefinition().setNodes(Arrays.asList((SchedulerNodeRequest) null));
        assertThrows(BusinessException.class, () -> service.preview(bundle));
        bundle.getDefinition().setNodes(List.of()); bundle.setBindings(List.of());
        assertDoesNotThrow(() -> service.preview(bundle));
    }

    @Test
    void requiresCompleteMappingAndRejectsUnavailableOrWrongModeJobs() {
        var request = request(); request.setJobMappings(Map.of());
        assertThrows(BusinessException.class, () -> service.importWorkflow(request));
        request.setJobMappings(Map.of("n1", 88L));
        when(jobs.selectList(any(Wrapper.class))).thenReturn(List.of());
        assertThrows(BusinessException.class, () -> service.importWorkflow(request));
        var target = targetJob(); target.setRuntimeMode("BATCH");
        when(jobs.selectList(any(Wrapper.class))).thenReturn(List.of(target));
        assertThrows(BusinessException.class, () -> service.importWorkflow(request));
        verifyNoInteractions(workflows);
    }

    @Test
    void ignoresSourceIdsForcesPausedAndUsesOnlyExplicitTargetMappings() {
        var created = new SchedulerWorkflowResponse(); created.setId(101L);
        when(workflows.createWorkflow(any())).thenReturn(created);
        when(workflows.getRequired(101L)).thenReturn(new SchedulerWorkflow());
        var request = request();
        service.importWorkflow(request);
        var settings = ArgumentCaptor.forClass(SchedulerWorkflowRequest.class);
        verify(workflows).createWorkflow(settings.capture());
        assertEquals("PAUSED", settings.getValue().getStatus());
        assertEquals("imported", settings.getValue().getWorkflowName());
        assertNull(settings.getValue().getAlertChannelId());
        var definition = ArgumentCaptor.forClass(SchedulerDefinitionRequest.class);
        verify(workflows).updateDefinition(eq(101L), definition.capture());
        assertEquals(88L, definition.getValue().getNodes().get(0).getJobId());
        assertEquals("v", definition.getValue().getVariables().get(0).getVariableValue());
        verifyNoInteractions(channels, channelService, workflowMapper);
    }

    @Test
    void requiresExplicitAlertDecisionAndChecksChannelTypeBeforeWriting() {
        var request = request();
        var channel = new SchedulerWorkflowBundle.ChannelReference(); channel.setName("alerts"); channel.setType("DINGTALK");
        request.getBundle().setAlertChannel(channel);
        assertThrows(BusinessException.class, () -> service.importWorkflow(request));
        request.setAlertChannelId(9L);
        var target = new NotificationChannel(); target.setId(9L); target.setType("EMAIL");
        when(channelService.getRequired(9L)).thenReturn(target);
        assertThrows(BusinessException.class, () -> service.importWorkflow(request));
        verifyNoInteractions(workflows);
    }

    @Test
    void fileVersionAndNestedFieldsAreValidated() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var beanValidator = factory.getValidator();
            assertTrue(beanValidator.validate(bundle()).isEmpty());
            var invalid = bundle(); invalid.setFormatVersion(2);
            assertFalse(beanValidator.validate(invalid).isEmpty());
            invalid = bundle(); invalid.getBindings().get(0).setJobType("unknown");
            assertFalse(beanValidator.validate(invalid).isEmpty());
        }
    }

    @Test
    void exportsPortableSettingsWithoutSourceIdsOrShellAndChannelSecrets() throws Exception {
        var source = new SchedulerWorkflow(); source.setId(1L); source.setWorkflowName("source");
        source.setStatus("ACTIVE"); source.setAlertChannelId(5L);
        when(workflows.getRequired(1L)).thenReturn(source);
        var node = SchedulerNodeResponse.builder().nodeKey("n1").jobId(900L).jobName("source")
                .jobType("SHELL").shellScript("secret-script").serverConnectionId(901L).build();
        var response = SchedulerDefinitionResponse.builder().nodes(List.of(node)).edges(List.of()).variables(List.of()).build();
        when(workflows.getDefinition(1L)).thenReturn(response);
        when(definitions.toDefinitionRequest(response)).thenReturn(bundle().getDefinition());
        var channel = new NotificationChannel(); channel.setName("alerts"); channel.setType("EMAIL"); channel.setConfigJson("secret-config");
        when(channelService.getRequired(5L)).thenReturn(channel);
        var exported = service.exportWorkflow(1L);
        assertNull(exported.getDefinition().getNodes().get(0).getJobId());
        assertNull(exported.getWorkflow().getAlertChannelId());
        assertEquals("PAUSED", exported.getWorkflow().getStatus());
        String json = new ObjectMapper().writeValueAsString(exported);
        assertFalse(json.contains("secret-script")); assertFalse(json.contains("secret-config"));
        assertFalse(json.contains("serverConnectionId"));
    }

    @Test
    void starRocksWorkflowExportKeepsOnlyTheJobBindingAndDropsLegacySqlSnapshotFields() {
        var source = new SchedulerWorkflow(); source.setId(2L); source.setWorkflowName("starrocks-source");
        when(workflows.getRequired(2L)).thenReturn(source);
        var node = SchedulerNodeResponse.builder().nodeKey("sr").nodeType("STARROCKS_SQL")
                .jobId(900L).jobName("source-check").jobType("STARROCKS_SQL")
                .starRocksConnectionId(41L).sql("SELECT old_snapshot")
                .executionMode("CHECK").resultAssertions(List.of()).assertionLogic("OR").build();
        var response = SchedulerDefinitionResponse.builder().nodes(List.of(node)).edges(List.of()).variables(List.of()).build();
        when(workflows.getDefinition(2L)).thenReturn(response);
        var definition = new SchedulerDefinitionRequest();
        var importedNode = new SchedulerNodeRequest(); importedNode.setNodeKey("sr"); importedNode.setNodeType("STARROCKS_SQL");
        importedNode.setStarRocksConnectionId(41L); importedNode.setSql("SELECT old_snapshot");
        importedNode.setExecutionMode("CHECK"); importedNode.setResultAssertions(List.of()); importedNode.setAssertionLogic("OR");
        definition.setNodes(List.of(importedNode)); definition.setEdges(List.of()); definition.setVariables(List.of());
        when(definitions.toDefinitionRequest(response)).thenReturn(definition);

        var exported = service.exportWorkflow(2L);

        var exportedNode = exported.getDefinition().getNodes().get(0);
        assertNull(exportedNode.getJobId());
        assertNull(exportedNode.getStarRocksConnectionId());
        assertNull(exportedNode.getSql());
        assertNull(exportedNode.getExecutionMode());
        assertNull(exportedNode.getResultAssertions());
        assertNull(exportedNode.getAssertionLogic());
        assertEquals("source-check", exported.getBindings().get(0).getJobName());
        assertEquals("STARROCKS_SQL", exported.getBindings().get(0).getJobType());
    }

    private static SchedulerWorkflowImportRequest request() {
        var request = new SchedulerWorkflowImportRequest(); request.setBundle(bundle());
        request.setWorkflowName(" imported "); request.setJobMappings(Map.of("n1", 88L)); return request;
    }
    private static Job targetJob() {
        var job = new Job(); job.setId(88L); job.setJobName("target"); job.setJobType("SQL");
        job.setRuntimeMode("STREAMING"); job.setTenantId(7L); return job;
    }
    private static SchedulerWorkflowBundle bundle() {
        var bundle = new SchedulerWorkflowBundle(); bundle.setFormat("rayflow-scheduler-workflow"); bundle.setFormatVersion(1);
        var settings = new SchedulerWorkflowRequest(); settings.setWorkflowName("source"); settings.setStatus("ACTIVE"); settings.setAlertChannelId(999L);
        bundle.setWorkflow(settings);
        var definition = new SchedulerDefinitionRequest();
        var node = new SchedulerNodeRequest(); node.setNodeKey("n1"); node.setJobId(900L); definition.setNodes(List.of(node));
        var variable = new SchedulerVariableRequest(); variable.setVariableKey("key"); variable.setVariableValue("v"); definition.setVariables(List.of(variable));
        bundle.setDefinition(definition);
        var binding = new SchedulerWorkflowBundle.Binding(); binding.setNodeKey("n1"); binding.setJobName("source"); binding.setJobType("SQL"); binding.setRuntimeMode("STREAMING");
        bundle.setBindings(List.of(binding)); return bundle;
    }
}
