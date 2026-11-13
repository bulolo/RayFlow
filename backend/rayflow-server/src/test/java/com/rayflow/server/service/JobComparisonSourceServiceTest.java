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

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.EnumSource(com.rayflow.server.model.request.job.JobSourceNamesRequest.ExistingJobStrategy.class)
    void migratesMixedNewAndExistingJobsUsingSelectedStrategy(
            com.rayflow.server.model.request.job.JobSourceNamesRequest.ExistingJobStrategy strategy) throws Exception {
        var document = com.rayflow.server.model.response.job.JobExportDocument.builder()
                .kind(JobTransferService.DOCUMENT_KIND).schemaVersion(JobTransferService.SCHEMA_VERSION)
                .jobs(java.util.List.of(
                        com.rayflow.server.model.response.job.JobExportDocument.JobDefinition.builder()
                                .jobName("existing").jobType("SQL").content("SELECT 2").build(),
                        com.rayflow.server.model.response.job.JobExportDocument.JobDefinition.builder()
                                .jobName("new-job").jobType("SQL").content("SELECT 3").build())).build();
        var json = new ObjectMapper().writeValueAsBytes(java.util.Map.of("code", 0, "data", document));
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/open/v1/jobs", exchange -> {
            exchange.sendResponseHeaders(200, json.length);
            exchange.getResponseBody().write(json);
            exchange.close();
        });
        server.start();
        try {
            var mapper = mock(JobComparisonSourceMapper.class);
            var access = mock(TenantAccessService.class);
            var source = new JobComparisonSource();
            source.setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort());
            source.setEncryptedApiKey("encrypted");
            when(mapper.selectOne(any())).thenReturn(source);
            var cipher = mock(SecretCipher.class);
            when(cipher.decrypt("encrypted")).thenReturn("rfk_test");
            var transfer = mock(JobTransferService.class);
            var target = mock(JobMigrationTargetService.class);
            var existing = com.rayflow.server.model.response.job.JobResponse.builder().id(19L).jobName("existing").build();
            var created = com.rayflow.server.model.response.job.JobResponse.builder().id(20L).jobName("new-job").build();
            when(target.findExistingJobs(any())).thenReturn(java.util.Map.of("existing", 19L));
            when(target.updateSql(any(), any())).thenReturn(com.rayflow.server.model.response.job.JobImportResponse.builder()
                    .importedCount(1).jobs(java.util.List.of(existing)).build());
            when(transfer.importJobs(any())).thenReturn(com.rayflow.server.model.response.job.JobImportResponse.builder()
                    .importedCount(1).jobs(java.util.List.of(created)).build());
            when(transfer.importJobs(any(), any())).thenReturn(com.rayflow.server.model.response.job.JobImportResponse.builder()
                    .importedCount(2).jobs(java.util.List.of(existing, created)).build());
            var service = new JobComparisonSourceService(mapper, access, cipher, new ObjectMapper(),
                    mock(JobComparisonService.class), mock(BuiltinPluginService.class));
            org.springframework.test.util.ReflectionTestUtils.setField(service, "jobTransferService", transfer);
            org.springframework.test.util.ReflectionTestUtils.setField(service, "jobMigrationTargetService", target);
            var request = new com.rayflow.server.model.request.job.JobSourceNamesRequest();
            request.setJobNames(java.util.List.of("existing", "new-job"));
            request.setExistingJobStrategy(strategy);

            var result = service.importJobs(request);

            assertThat(result.getImportedCount()).isEqualTo(2);
            assertThat(result.getJobs()).extracting("id").containsExactly(19L, 20L);
            var importedDocument = ArgumentCaptor.forClass(com.rayflow.server.model.response.job.JobExportDocument.class);
            if (strategy == com.rayflow.server.model.request.job.JobSourceNamesRequest.ExistingJobStrategy.SQL_ONLY) {
                verify(transfer).importJobs(importedDocument.capture());
                assertThat(importedDocument.getValue().getJobs()).extracting("jobName").containsExactly("new-job");
            } else {
                verify(transfer).importJobs(importedDocument.capture(), org.mockito.ArgumentMatchers.eq(java.util.Map.of("existing", 19L)));
                assertThat(importedDocument.getValue().getJobs()).hasSize(2);
                org.mockito.Mockito.verify(target, org.mockito.Mockito.never()).updateSql(any(), any());
            }
        } finally {
            server.stop(0);
        }
    }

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
