package com.rayflow.server.service.lineage;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.DebeziumCdcJobMapper;
import com.rayflow.server.mapper.JobLineageMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.PaimonCatalogMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobLineage;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.VariableService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class JobLineageServiceTest {

    private final JobLineageMapper lineageMapper = mock(JobLineageMapper.class);
    private final PaimonCatalogMapper catalogMapper = mock(PaimonCatalogMapper.class);
    private final DebeziumCdcJobMapper debeziumMapper = mock(DebeziumCdcJobMapper.class);
    private final VariableService variables = mock(VariableService.class);
    private final JobLineageService service = new JobLineageService(
            mock(JobMapper.class), lineageMapper, debeziumMapper, catalogMapper, mock(TenantAccessService.class),
            variables, new ObjectMapper());

    @Test
    void refreshReplacesTheJobLineageWithRenderedSqlEdges() {
        Job job = sqlJob();
        job.setGenerateLineage(true);
        when(variables.renderText(job.getContent(), 7L, Map.of(), false))
                .thenReturn("INSERT INTO report_orders SELECT * FROM raw_orders");

        service.refreshForSavedJob(job);

        var writes = inOrder(lineageMapper);
        writes.verify(lineageMapper).deleteForJob(12L, 7L);
        var edge = ArgumentCaptor.forClass(JobLineage.class);
        writes.verify(lineageMapper).insert(edge.capture());
        verifyNoInteractions(catalogMapper, debeziumMapper);
        assertThat(edge.getValue())
                .extracting(JobLineage::getTenantId, JobLineage::getJobId, JobLineage::getSourceTable,
                        JobLineage::getTargetTable, JobLineage::getRuntimeModeSnapshot)
                .containsExactly(7L, 12L, "default_catalog.default_database.raw_orders",
                        "default_catalog.default_database.report_orders", "STREAMING");
    }

    @Test
    void disablingLineageRemovesStoredEdgesWithoutReadingExternalMetadata() {
        Job job = sqlJob();
        job.setGenerateLineage(false);

        service.refreshForSavedJob(job);

        verify(lineageMapper).deleteForJob(12L, 7L);
        verifyNoInteractions(catalogMapper, debeziumMapper, variables);
    }

    private static Job sqlJob() {
        Job job = new Job();
        job.setId(12L);
        job.setTenantId(7L);
        job.setJobType("SQL");
        job.setRuntimeMode("STREAMING");
        job.setContent("INSERT INTO report_orders SELECT * FROM ${orders}");
        return job;
    }
}
