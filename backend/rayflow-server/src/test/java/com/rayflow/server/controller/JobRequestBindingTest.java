package com.rayflow.server.controller;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.exception.GlobalExceptionHandler;
import com.rayflow.server.exception.JobSubmissionException;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.security.AuthorizationInterceptor;
import com.rayflow.server.service.EditionService;
import com.rayflow.server.service.JobService;
import com.rayflow.server.service.JobRuntimeService;
import com.rayflow.server.service.TenantAccessService;
import com.rayflow.server.service.WorkspacePermissionService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.stream.Stream;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class JobRequestBindingTest {
    private final JobService jobs = mock(JobService.class);
    private final JobRuntimeService runtime = mock(JobRuntimeService.class);
    private final WorkspacePermissionService permissions = mock(WorkspacePermissionService.class);
    private final JobController controller = new JobController(jobs, null, null, null, runtime, null, null, null, permissions);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(controller)
            .setControllerAdvice(new GlobalExceptionHandler())
            .addInterceptors(new AuthorizationInterceptor(mock(TenantAccessService.class),
                    mock(EditionService.class), permissions, jobs))
            .build();

    @ParameterizedTest
    @MethodSource("invalidRequests")
    void returnsBadRequestWithoutInvokingJobService(MockHttpServletRequestBuilder request) throws Exception {
        mvc.perform(request)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.msg").isNotEmpty());
        verifyNoInteractions(jobs);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void checksTheJobTypePermissionForAValidPathId(boolean canReadScheduler) throws Exception {
        Job job = new Job();
        job.setId(42L);
        job.setJobType("SQL");
        when(jobs.getRequired(42L)).thenReturn(job);
        when(permissions.hasPermission("scheduler:read")).thenReturn(canReadScheduler);
        when(jobs.getDetail(42L, canReadScheduler)).thenReturn(job);

        mvc.perform(get("/api/jobs/42"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(42));
        verify(permissions).requireJobPermission("SQL", "read");
        verify(jobs).getDetail(42L, canReadScheduler);
    }

    @Test
    void keepsTheFailureContractAndReturnsTheExecutionIdForDebugSubmission() throws Exception {
        Job job = new Job();
        job.setId(42L);
        job.setJobType("SQL");
        when(jobs.getRequired(42L)).thenReturn(job);
        when(runtime.debugJob(42L)).thenThrow(new JobSubmissionException(new BusinessException(400, "提交失败"), 91L));

        mvc.perform(post("/api/jobs/42:debug"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.msg").value("提交失败"))
                .andExpect(header().string(JobSubmissionException.EXECUTION_ID_HEADER, "91"));
    }

    private static Stream<MockHttpServletRequestBuilder> invalidRequests() {
        return Stream.of(
                post("/api/jobs").contentType(APPLICATION_JSON).content("{"),
                post("/api/jobs").contentType(APPLICATION_JSON),
                get("/api/jobs").param("page", "invalid"),
                get("/api/jobs/invalid"),
                get("/api/jobs/9223372036854775808"));
    }
}
