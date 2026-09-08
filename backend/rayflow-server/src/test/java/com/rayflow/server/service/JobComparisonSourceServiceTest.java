package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.JobComparisonSourceMapper;
import com.rayflow.server.model.entity.JobComparisonSource;
import com.rayflow.server.model.entity.User;
import com.rayflow.server.model.request.job.JobComparisonSourceRequest;
import com.rayflow.server.security.SecretCipher;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JobComparisonSourceServiceTest {

    @Test
    void clearsOnlyTheCurrentWorkspaceSource() {
        JobComparisonSourceMapper mapper = mock(JobComparisonSourceMapper.class);
        TenantAccessService access = mock(TenantAccessService.class);
        JobComparisonSource source = new JobComparisonSource();
        source.setId(9L);
        source.setTenantId(7L);
        when(access.requireCurrentTenantId()).thenReturn(7L);
        when(mapper.selectOne(any())).thenReturn(source);
        JobComparisonSourceService service = new JobComparisonSourceService(
                mapper,
                access,
                mock(SecretCipher.class),
                new ObjectMapper(),
                mock(JobComparisonService.class),
                mock(BuiltinPluginService.class));

        service.clear();

        verify(access).requireCurrentTenantAdmin();
        verify(mapper).deleteById(9L);
    }

    @Test
    void resolvesWorkspaceFromApiKeyWhenSaving() throws Exception {
        AtomicReference<String> apiKeyHeader = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/open/v1/jobs", exchange -> {
            apiKeyHeader.set(exchange.getRequestHeaders().getFirst("X-RayFlow-API-Key"));
            byte[] body = "{\"code\":0,\"msg\":\"success\",\"data\":{\"kind\":\"rayflow/FlinkJobs\",\"schemaVersion\":1,\"sourceWorkspaceName\":\"生产\",\"sourceWorkspaceSlug\":\"prod\",\"jobs\":[]}}"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        try {
            JobComparisonSourceMapper mapper = mock(JobComparisonSourceMapper.class);
            TenantAccessService access = mock(TenantAccessService.class);
            SecretCipher cipher = mock(SecretCipher.class);
            User user = new User(); user.setId(9L);
            when(access.requireCurrentTenantId()).thenReturn(7L);
            when(access.requireCurrentUser()).thenReturn(user);
            when(cipher.encrypt("rfk_example")).thenReturn("encrypted");
            when(cipher.decrypt("encrypted")).thenReturn("rfk_example");
            JobComparisonSourceService service = new JobComparisonSourceService(
                    mapper, access, cipher, new ObjectMapper(), mock(JobComparisonService.class),
                    mock(BuiltinPluginService.class));
            JobComparisonSourceRequest request = new JobComparisonSourceRequest();
            request.setSourceName("生产来源");
            request.setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort());
            request.setApiKey("rfk_example");

            var response = service.save(request);

            ArgumentCaptor<JobComparisonSource> source = ArgumentCaptor.forClass(JobComparisonSource.class);
            verify(mapper).insert(source.capture());
            assertThat(apiKeyHeader.get()).isEqualTo("rfk_example");
            assertThat(source.getValue().getWorkspaceName()).isEqualTo("生产");
            assertThat(source.getValue().getWorkspaceSlug()).isEqualTo("prod");
            assertThat(response.getWorkspaceName()).isEqualTo("生产");
            assertThat(response.getWorkspaceSlug()).isEqualTo("prod");
        } finally {
            server.stop(0);
        }
    }
}
