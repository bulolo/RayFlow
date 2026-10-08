package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.model.entity.SchedulerNodeExecution;
import com.rayflow.server.model.entity.SchedulerWorkflowEdge;
import com.rayflow.server.model.entity.SchedulerWorkflowNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static com.rayflow.server.model.enums.SchedulerConstants.EDGE_STRATEGY_WAIT_ENDED;
import static com.rayflow.server.model.enums.SchedulerConstants.EDGE_STRATEGY_WAIT_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_FAILED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_RUNNING;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SKIPPED;
import static com.rayflow.server.model.enums.SchedulerConstants.EXECUTION_STATUS_SUCCESS;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SchedulerWorkflowGraphPolicyTest {

    private final SchedulerWorkflowGraphPolicy policy = new SchedulerWorkflowGraphPolicy();

    @Test
    void ordersDagByDependencies() {
        List<String> order = policy.topologicalOrder(
                List.of(node("extract"), node("transform"), node("load")),
                List.of(edge("extract", "transform", null), edge("transform", "load", null)));

        assertEquals(List.of("extract", "transform", "load"), order);
    }

    @Test
    void rejectsCyclicDag() {
        assertThrows(BusinessException.class, () -> policy.topologicalOrder(
                List.of(node("a"), node("b")),
                List.of(edge("a", "b", null), edge("b", "a", null))));
    }

    @Test
    void keepsDefinitionOrderForIndependentNodesAndAcceptsDuplicateEdgesDeterministically() {
        List<String> order = policy.topologicalOrder(
                List.of(node("first"), node("second"), node("third")),
                List.of(edge("second", "third", null), edge("second", "third", null)));

        assertEquals(List.of("first", "second", "third"), order);
    }

    @Test
    void evaluatesDependencyStrategies() {
        assertTrue(policy.dependenciesSatisfied(
                "downstream",
                List.of(edge("upstream", "downstream", null)),
                Map.of("upstream", execution(EXECUTION_STATUS_SUCCESS))));

        assertFalse(policy.dependenciesSatisfied(
                "downstream",
                List.of(edge("upstream", "downstream", null)),
                Map.of("upstream", execution(EXECUTION_STATUS_RUNNING))));

        assertTrue(policy.dependenciesSatisfied(
                "downstream",
                List.of(edge("upstream", "downstream", EDGE_STRATEGY_WAIT_FAILED)),
                Map.of("upstream", execution(EXECUTION_STATUS_FAILED))));

        assertTrue(policy.dependenciesSatisfied(
                "downstream",
                List.of(edge("upstream", "downstream", EDGE_STRATEGY_WAIT_ENDED)),
                Map.of("upstream", execution(EXECUTION_STATUS_FAILED))));

        assertTrue(policy.dependenciesSatisfied(
                "downstream",
                List.of(edge("upstream", "downstream", null)),
                Map.of("upstream", execution(EXECUTION_STATUS_SKIPPED))));

        assertFalse(policy.dependenciesSatisfied(
                "downstream",
                List.of(edge("upstream", "downstream", null)),
                Map.of("upstream", execution(EXECUTION_STATUS_FAILED))));

        assertTrue(policy.dependenciesSatisfied(
                "downstream",
                List.of(edge("upstream", "downstream", null)),
                Map.of("upstream", execution(EXECUTION_STATUS_FAILED)),
                true));

        assertFalse(policy.dependenciesSatisfied(
                "downstream",
                List.of(edge("upstream", "downstream", EDGE_STRATEGY_WAIT_FAILED)),
                Map.of("upstream", execution(EXECUTION_STATUS_SUCCESS)),
                true));

        assertTrue(policy.dependenciesSatisfied(
                "downstream",
                List.of(edge("upstream", "downstream", EDGE_STRATEGY_WAIT_ENDED)),
                Map.of("upstream", execution(EXECUTION_STATUS_SKIPPED))));
    }

    private static SchedulerWorkflowNode node(String key) {
        SchedulerWorkflowNode node = new SchedulerWorkflowNode();
        node.setNodeKey(key);
        return node;
    }

    private static SchedulerWorkflowEdge edge(String from, String to, String strategy) {
        SchedulerWorkflowEdge edge = new SchedulerWorkflowEdge();
        edge.setFromNodeKey(from);
        edge.setToNodeKey(to);
        edge.setStrategy(strategy);
        return edge;
    }

    private static SchedulerNodeExecution execution(String status) {
        SchedulerNodeExecution execution = new SchedulerNodeExecution();
        execution.setStatus(status);
        return execution;
    }
}
