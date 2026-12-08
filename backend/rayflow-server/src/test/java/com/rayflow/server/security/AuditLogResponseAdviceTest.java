package com.rayflow.server.security;

import com.rayflow.common.result.R;
import com.rayflow.server.model.response.job.JobImportValidationResponse;
import com.rayflow.server.model.response.resource.BatchOperationResponse;
import com.rayflow.server.model.response.resource.DataSourceInspection;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class AuditLogResponseAdviceTest {

    private final AuditLogResponseAdvice advice = new AuditLogResponseAdvice();

    @Test
    void recordsApplicationFailureReturnedWithHttpSuccessEnvelope() {
        MockHttpServletRequest servletRequest = new MockHttpServletRequest();

        advice.beforeBodyWrite(R.ok(false), null, MediaType.APPLICATION_JSON,
                MappingJackson2HttpMessageConverter.class, new ServletServerHttpRequest(servletRequest), null);

        assertEquals("操作未成功（接口返回 false）",
                servletRequest.getAttribute(AuditLogRequestContext.FAILURE_REASON_ATTRIBUTE));
    }

    @Test
    void recordsPartialBatchFailureButLeavesSuccessfulResponseUnchanged() {
        MockHttpServletRequest servletRequest = new MockHttpServletRequest();
        BatchOperationResponse batch = BatchOperationResponse.builder().succeeded(3).failed(2).build();

        advice.beforeBodyWrite(R.ok(batch), null, MediaType.APPLICATION_JSON,
                MappingJackson2HttpMessageConverter.class, new ServletServerHttpRequest(servletRequest), null);

        assertEquals("批量操作部分失败：成功 3，失败 2",
                servletRequest.getAttribute(AuditLogRequestContext.FAILURE_REASON_ATTRIBUTE));
        MockHttpServletRequest successRequest = new MockHttpServletRequest();
        advice.beforeBodyWrite(R.ok(true), null, MediaType.APPLICATION_JSON,
                MappingJackson2HttpMessageConverter.class, new ServletServerHttpRequest(successRequest), null);
        assertNull(successRequest.getAttribute(AuditLogRequestContext.FAILURE_REASON_ATTRIBUTE));
    }

    @Test
    void recordsConnectionAndValidationFailuresWithHttpSuccessEnvelope() {
        MockHttpServletRequest check = new MockHttpServletRequest();
        advice.beforeBodyWrite(R.ok(new DataSourceInspection.Check(false, "NETWORK", "连接超时", null)),
                null, MediaType.APPLICATION_JSON, MappingJackson2HttpMessageConverter.class,
                new ServletServerHttpRequest(check), null);
        assertEquals("连接超时", check.getAttribute(AuditLogRequestContext.FAILURE_REASON_ATTRIBUTE));

        MockHttpServletRequest validation = new MockHttpServletRequest();
        advice.beforeBodyWrite(R.ok(JobImportValidationResponse.builder().valid(false).build()),
                null, MediaType.APPLICATION_JSON, MappingJackson2HttpMessageConverter.class,
                new ServletServerHttpRequest(validation), null);
        assertEquals("作业导入校验未通过", validation.getAttribute(AuditLogRequestContext.FAILURE_REASON_ATTRIBUTE));
    }
}
