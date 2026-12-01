package com.rayflow.server.service;

import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.Variable;
import com.rayflow.server.model.response.resource.VariableJobReferenceResponse;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class VariableJobReferencesTest {

    @Test
    void countsEachJobOnceAcrossSqlAndArgsAndExcludesDateMacros() {
        Job first = job(1L, "first", "${catalog} ${ catalog } ${yyyy}", "--catalog ${catalog}");
        Job second = job(2L, "second", "${catalog_dev}", "--catalog ${catalog}");
        Job third = job(3L, "third", "${unregistered}", null);

        assertThat(VariableService.countJobReferences(
                List.of(first, second, third), Set.of("catalog", "catalog_dev", "yyyy")))
                .isEqualTo(Map.of("catalog", 2L, "catalog_dev", 1L));
    }

    @Test
    void listsOnlyMatchingJobsUsingCurrentWorkspaceAndReadableJobTypes() {
        JobMapper jobs = mock(JobMapper.class);
        WorkspacePermissionService permissions = mock(WorkspacePermissionService.class);
        VariableService service = spy(new VariableService(mock(TenantAccessService.class), jobs, permissions));
        Variable variable = new Variable();
        variable.setId(3L);
        variable.setTenantId(9L);
        variable.setVariableName("catalog");
        doReturn(variable).when(service).getRequired(3L);
        when(permissions.jobTypesWithPermission("read")).thenReturn(List.of("SQL"));
        when(jobs.listVariableReferenceSources(9L, List.of("SQL"))).thenReturn(List.of(
                job(1L, "uses-catalog", "${ catalog }", "${catalog}"),
                job(2L, "other-catalog", "${catalog_dev}", null)));

        assertThat(service.listJobReferences(3L))
                .containsExactly(new VariableJobReferenceResponse(1L, "uses-catalog", "SQL"));
    }

    @Test
    void doesNotReadJobsWhenTheCallerHasNoJobReadPermission() {
        JobMapper jobs = mock(JobMapper.class);
        WorkspacePermissionService permissions = mock(WorkspacePermissionService.class);
        VariableService service = spy(new VariableService(mock(TenantAccessService.class), jobs, permissions));
        Variable variable = new Variable();
        variable.setTenantId(9L);
        doReturn(variable).when(service).getRequired(3L);
        when(permissions.jobTypesWithPermission("read")).thenReturn(List.of());

        assertThat(service.listJobReferences(3L)).isEmpty();
        verifyNoInteractions(jobs);
    }

    private static Job job(long id, String name, String content, String args) {
        Job job = new Job();
        job.setId(id);
        job.setJobName(name);
        job.setJobType("SQL");
        job.setContent(content);
        job.setArgs(args);
        return job;
    }
}
