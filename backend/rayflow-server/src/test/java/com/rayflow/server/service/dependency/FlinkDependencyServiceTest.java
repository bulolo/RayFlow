package com.rayflow.server.service.dependency;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.service.TenantAccessService;
import org.junit.jupiter.api.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FlinkDependencyServiceTest {
    private JdbcTemplate db;
    private TenantAccessService access;
    private FlinkDependencyService service;
    private FlinkDependencyCatalog catalog;
    private FlinkDependencyStorage storage;
    @BeforeEach void setup() {
        db = mock(JdbcTemplate.class); access = mock(TenantAccessService.class); catalog = new FlinkDependencyCatalog();
        when(access.requireCurrentTenantId()).thenReturn(42L);
        when(db.queryForObject(anyString(), eq(Long.class))).thenReturn(0L);
        storage = mock(FlinkDependencyStorage.class);
        service = new FlinkDependencyService(db, new ObjectMapper(), access, catalog, mock(FlinkDependencyDownloader.class), storage);
    }
    @AfterEach void stop() { service.stop(); }
    private FlinkDependencyService.Request request(String profile, String action, List<String> components) {
        return new FlinkDependencyService.Request(profile, action, components, null);
    }
    @Test void rejectsMutationsBeforeStorageAccessWithoutAdminRole() {
        doThrow(new BusinessException(403, "forbidden")).when(access).requireCurrentTenantAdmin();
        assertThrows(BusinessException.class, () -> service.start(request(catalog.profiles().get(0).id(), "PREPARE", null)));
        verifyNoInteractions(db);
    }
    @Test void blocksIncompleteFlink23AndUnknownCoordinates() {
        assertThrows(BusinessException.class, () -> service.start(request("flink-2.3.0", "PREPARE", null)));
        assertThrows(BusinessException.class, () -> service.start(request(catalog.profiles().get(0).id(), "PREPARE", List.of("../../etc/passwd"))));
        verifyNoInteractions(db);
    }
    @Test void scopesDurableTasksToTenantAndRejectsConcurrentTask() {
        String profile = catalog.profiles().get(0).id();
        var task = service.start(request(profile, "PREPARE", List.of("mysql-connector-java")));
        assertEquals("QUEUED", task.status());
        assertEquals(1, task.items().size());
        verify(db).update(startsWith("INSERT INTO rf_flink_dependency_task"), eq(task.id()), eq(42L), eq(profile), eq("PREPARE"), anyString(), anyString());
        when(db.update(startsWith("INSERT INTO rf_flink_dependency_task"), any(), any(), any(), any(), any(), any())).thenThrow(new DuplicateKeyException("active"));
        assertEquals(409, assertThrows(BusinessException.class, () -> service.start(request(profile, "CHECK", null))).getCode());
    }
    @Test void rejectsCleanupWithoutExplicitPreviewSelection() {
        assertThrows(BusinessException.class, () -> service.start(request(catalog.profiles().get(0).id(), "CLEANUP", null)));
        verifyNoInteractions(db);
    }
    @Test void recognizesPlatformPaimonAdapterAndChecksObjectPresence() throws Exception {
        var profile = catalog.profiles().get(0);
        var artifact = profile.components().get(0);
        var row = new FlinkDependencyService.ExistingResource(7, "PLATFORM", "s3://artifacts/flink-jars/system/adapter.jar", "sha256:test", "UNCHECKED", 0);
        org.mockito.Mockito.doReturn(List.of(row)).when(db).query(
                contains("resource_scope='PLATFORM' OR (resource_scope='TENANT' AND tenant_id=?)"),
                org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<FlinkDependencyService.ExistingResource>>any(),
                eq(42L), eq(artifact.version()), eq("2.2"), eq("2.2.1"), eq("paimon-flink"), eq(artifact.id()), eq(artifact.id() + "-" + profile.id()));
        when(storage.resourceSize(row.storageUri())).thenReturn(12345L);
        var found = service.existingResource(42, profile, artifact);
        assertEquals("PRESENT", found.status());
        assertEquals(12345L, found.byteSize());
        when(storage.resourceSize(row.storageUri())).thenReturn(-1L);
        assertEquals("MISSING", service.existingResource(42, profile, artifact).status());
        when(storage.resourceSize(row.storageUri())).thenThrow(new java.io.IOException("offline"));
        assertEquals("UNAVAILABLE", service.existingResource(42, profile, artifact).status());
    }
}
