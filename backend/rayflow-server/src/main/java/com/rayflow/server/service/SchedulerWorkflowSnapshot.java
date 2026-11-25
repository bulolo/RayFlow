package com.rayflow.server.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.response.scheduler.SchedulerDefinitionResponse;

/** Reads the definition and preserves field presence for older workflow snapshots. */
record SchedulerWorkflowSnapshot(SchedulerDefinitionResponse definition, JsonNode workflowFields) {

    static SchedulerWorkflowSnapshot read(ObjectMapper objectMapper, String json) throws JsonProcessingException {
        JsonNode root = objectMapper.readTree(json);
        return new SchedulerWorkflowSnapshot(
                objectMapper.treeToValue(root, SchedulerDefinitionResponse.class), root.path("workflow"));
    }

    boolean hasWorkflowSettings() {
        return definition != null && definition.getWorkflow() != null && workflowFields.isObject();
    }

    boolean hasWorkflowField(String fieldName) {
        return workflowFields.has(fieldName);
    }
}
