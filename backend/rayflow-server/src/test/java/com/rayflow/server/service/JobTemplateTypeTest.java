package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.converter.ResourceConverter;
import com.rayflow.server.model.request.resource.JobTemplateRequest;
import com.rayflow.server.model.response.resource.JobTemplateResponse;
import org.junit.jupiter.api.Test;
import io.swagger.v3.core.converter.ModelConverters;
import com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper;
import com.rayflow.server.model.entity.JobTemplate;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.junit.jupiter.api.Assertions.*;

class JobTemplateTypeTest {
    @Test
    @SuppressWarnings("unchecked")
    void oldClientUpdateDoesNotConvertShellTemplateToSql() {
        var access = mock(TenantAccessService.class);
        var service = spy(new JobTemplateService(access));
        LambdaQueryChainWrapper<JobTemplate> query = mock(LambdaQueryChainWrapper.class);
        when(query.eq(any(), any())).thenReturn(query);
        when(query.ne(anyBoolean(), any(), any())).thenReturn(query);
        when(query.count()).thenReturn(0L);
        doReturn(query).when(service).lambdaQuery();
        var existing = new JobTemplate();
        existing.setId(1L);
        existing.setJobType("SHELL");
        doReturn(existing).when(service).getRequired(1L);
        doReturn(true).when(service).updateById(any(JobTemplate.class));
        var update = new JobTemplate();
        update.setTemplateName("check");
        update.setTemplateCategory("ops");
        update.setContent("hostname");
        service.updateTemplate(1L, update);
        assertEquals("SHELL", update.getJobType());
        verify(access).requirePlatformAdmin();
        verify(service).updateById(update);
    }

    @Test
    void preservesSdkSchemaNamesWhileAddingTemplateType() {
        var request = ModelConverters.getInstance().read(JobTemplateRequest.class).get("FlinkJobTemplateRequest");
        var response = ModelConverters.getInstance().read(JobTemplateResponse.class).get("FlinkJobTemplateResponse");
        assertNotNull(request);
        assertNotNull(response);
        assertTrue(request.getProperties().containsKey("jobType"));
        assertTrue(response.getProperties().containsKey("jobType"));
    }

    @Test
    void defaultsOldClientsToSqlAndRejectsUnsupportedTypes() {
        assertEquals("SQL", JobTemplateService.normalizeJobType(null));
        assertEquals("SQL", JobTemplateService.normalizeJobType("SQL"));
        assertEquals("SHELL", JobTemplateService.normalizeJobType("SHELL"));
        assertThrows(BusinessException.class, () -> JobTemplateService.normalizeJobType("JAR"));
        assertThrows(BusinessException.class, () -> JobTemplateService.normalizeJobType(""));
    }

    @Test
    void conversionPreservesTypeAndDistinguishesOmittedType() {
        var request = new JobTemplateRequest();
        assertNull(ResourceConverter.toEntity(request).getJobType());
        request.setJobType("SHELL");
        assertEquals("SHELL", JobTemplateResponse.from(ResourceConverter.toEntity(request)).getJobType());
    }
}
