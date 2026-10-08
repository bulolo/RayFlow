package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.SchedulerExecutionMapper;
import com.rayflow.server.mapper.SchedulerNodeExecutionMapper;
import com.rayflow.server.mapper.SchedulerWorkflowVersionMapper;
import com.rayflow.server.model.entity.SchedulerExecution;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflowVersion;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class SchedulerWorkflowExecutionQueryServiceTest {

    private final SchedulerExecutionMapper executionMapper = mock(SchedulerExecutionMapper.class);
    private final SchedulerNodeExecutionMapper nodeExecutionMapper = mock(SchedulerNodeExecutionMapper.class);
    private final SchedulerWorkflowVersionMapper versionMapper = mock(SchedulerWorkflowVersionMapper.class);
    private final SchedulerWorkflowExecutionQueryService service = new SchedulerWorkflowExecutionQueryService(
            executionMapper,
            nodeExecutionMapper,
            versionMapper,
            mock(SchedulerExecutionLogService.class),
            mock(UserService.class),
            new ObjectMapper());

    @Test
    void ordersNodeHistoryByItsImmutableWorkflowSnapshot() {
        SchedulerExecution execution = new SchedulerExecution();
        execution.setId(40L);
        execution.setVersionId(8L);
        SchedulerWorkflowVersion version = new SchedulerWorkflowVersion();
        version.setSnapshotJson("""
                {"nodes":[{"nodeKey":"start"},{"nodeKey":"load"},{"nodeKey":"transform"}],
                 "edges":[{"fromNodeKey":"start","toNodeKey":"load"},
                          {"fromNodeKey":"start","toNodeKey":"transform"},
                          {"fromNodeKey":"start","toNodeKey":"load"}]}
                """);
        when(versionMapper.selectById(8L)).thenReturn(version);
        when(nodeExecutionMapper.selectList(any())).thenReturn(List.of(
                nodeExecution(1L, "load"),
                nodeExecution(2L, "start"),
                nodeExecution(3L, "transform")));

        List<SchedulerNodeExecution> rows = service.listNodeExecutions(execution, 2L);

        assertEquals(List.of("start", "load", "transform"),
                rows.stream().map(SchedulerNodeExecution::getNodeKey).toList());
    }

    private static SchedulerNodeExecution nodeExecution(Long id, String nodeKey) {
        SchedulerNodeExecution execution = new SchedulerNodeExecution();
        execution.setId(id);
        execution.setNodeKey(nodeKey);
        return execution;
    }
}
