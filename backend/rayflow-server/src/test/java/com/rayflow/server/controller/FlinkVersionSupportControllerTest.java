package com.rayflow.server.controller;

import com.rayflow.server.model.constants.BuiltinResourceNames;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class FlinkVersionSupportControllerTest {
    @Test
    void listsTheSameComponentsInTheSameOrderForBothVersionLines() {
        var data = new FlinkVersionSupportController().getVersionSupport().getData();
        var baseline = data.components().stream().map(FlinkVersionSupportController.ComponentVersion::name).toList();
        var planned = data.plannedVersions().get(0).components().stream()
                .map(FlinkVersionSupportController.ComponentVersion::name).toList();
        org.junit.jupiter.api.Assertions.assertEquals(baseline, planned);
        org.junit.jupiter.api.Assertions.assertEquals(13, baseline.size());
        org.junit.jupiter.api.Assertions.assertEquals("支持", data.components().get(12).status());
    }

    @Test
    void everySupportEntryHasEvidenceAndBothLinesHaveResearchDates() {
        var data = new FlinkVersionSupportController().getVersionSupport().getData();
        org.junit.jupiter.api.Assertions.assertNotNull(java.time.LocalDate.parse(data.checkedOn()));
        for (var planned : data.plannedVersions()) {
            org.junit.jupiter.api.Assertions.assertNotNull(java.time.LocalDate.parse(planned.checkedOn()));
            java.util.stream.Stream.concat(data.components().stream(), planned.components().stream())
                    .forEach(component -> {
                        org.junit.jupiter.api.Assertions.assertNotNull(component.sourceUrl(), component.name());
                        org.junit.jupiter.api.Assertions.assertTrue(component.sourceUrl().startsWith("https://"), component.name());
                        org.junit.jupiter.api.Assertions.assertFalse(component.purpose().contains("最低"), component.name());
                    });
        }
    }

    @Test
    void exposesPackagedManifestAsReadOnlyVersionData() throws Exception {
        MockMvcBuilders.standaloneSetup(new FlinkVersionSupportController()).build()
                .perform(get("/api/flink/version-support"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.flinkVersion").value(BuiltinResourceNames.FLINK_VERSION))
                .andExpect(jsonPath("$.data.flinkLine").value(BuiltinResourceNames.FLINK_LINE))
                .andExpect(jsonPath("$.data.components[?(@.name == 'Paimon Flink Adapter')].version")
                        .value(org.hamcrest.Matchers.contains(BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION)))
                .andExpect(jsonPath("$.data.components[?(@.name == 'Kafka SQL Connector')].version")
                        .value(org.hamcrest.Matchers.contains(BuiltinResourceNames.KAFKA_CONNECTOR_JAR_VERSION)))
                .andExpect(jsonPath("$.data.components[?(@.name == 'SQL Server CDC')].version")
                        .value(org.hamcrest.Matchers.contains(BuiltinResourceNames.FLINK_CDC_JAR_VERSION)))
                .andExpect(jsonPath("$.data.verified").doesNotExist())
                .andExpect(jsonPath("$.data.plannedVersions[0].flinkVersion").value("2.3.0"))
                .andExpect(jsonPath("$.data.plannedVersions[0].flinkLine").value("2.3"))
                .andExpect(jsonPath("$.data.plannedVersions[0].components[?(@.name == 'Kafka SQL Connector')].status")
                        .value(org.hamcrest.Matchers.contains("暂无官方版本")))
                .andExpect(jsonPath("$.data.plannedVersions[0].components[1].version").isEmpty())
                .andExpect(jsonPath("$.data.components[0].status").value("可用"))
                .andExpect(jsonPath("$.data.plannedVersions[0].components[0].status").value("可用"))
                .andExpect(jsonPath("$.data.plannedVersions[0].components[2].version").value("2.0.0"))
                .andExpect(jsonPath("$.data.plannedVersions[0].components[2].status").value("缺少配套 Adapter"));
    }
}
