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
    private BuiltinFlinkRuntimeControl runtimeControl;
    @BeforeEach void setup() {
        db = mock(JdbcTemplate.class); access = mock(TenantAccessService.class); catalog = new FlinkDependencyCatalog(mock(JdbcTemplate.class), new ObjectMapper());
        when(db.queryForObject(anyString(), eq(Long.class))).thenReturn(0L);
        storage = mock(FlinkDependencyStorage.class);
        runtimeControl = mock(BuiltinFlinkRuntimeControl.class);
        service = new FlinkDependencyService(db, new ObjectMapper(), access, catalog, mock(FlinkDependencyDownloader.class), storage, runtimeControl);
    }
    @AfterEach void stop() { service.stop(); }
    private FlinkDependencyService.Request request(String profile, String action, List<String> components) {
        return new FlinkDependencyService.Request(profile, action, components, null);
    }
    @Test void rejectsMutationsBeforeStorageAccessWithoutPlatformAdminRole() {
        doThrow(new BusinessException(403, "forbidden")).when(access).requirePlatformAdmin();
        assertThrows(BusinessException.class, () -> service.start(request(catalog.profiles().get(0).id(), "PREPARE", null)));
        verifyNoInteractions(db);
    }
    @Test void blocksIncompleteFlink23AndUnknownCoordinates() {
        assertThrows(BusinessException.class, () -> service.start(request("flink-2.3.x", "PREPARE", null)));
        assertThrows(BusinessException.class, () -> service.start(request(catalog.profiles().get(0).id(), "PREPARE", List.of("../../etc/passwd"))));
        verifyNoInteractions(db);
    }
    @Test void catalogProvidesPaimonActionFromTheManagedRuntime() {
        assertTrue(catalog.profiles().get(0).components().stream()
                .allMatch(component -> component.loadTarget().equals("FLINK_LIB")));
        assertEquals("FLINK_LIB", catalog.profiles().get(0).components().stream()
                .filter(component -> component.id().equals("paimon-flink-action"))
                .findFirst().orElseThrow().loadTarget());
    }
    @Test void scopesDurableTasksToPlatformAndRejectsConcurrentTask() {
        String profile = catalog.profiles().get(0).id();
        var task = service.start(request(profile, "PREPARE", List.of("mysql-connector-java")));
        assertEquals("QUEUED", task.status());
        assertEquals(1, task.items().size());
        verify(db).update(startsWith("INSERT INTO rf_flink_dependency_task"), eq(task.id()), eq(profile), eq("PREPARE"), anyString(), anyString());
        when(db.update(startsWith("INSERT INTO rf_flink_dependency_task"), any(), any(), any(), any(), any())).thenThrow(new DuplicateKeyException("active"));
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
                contains("resource_scope='PLATFORM'"),
                org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<FlinkDependencyService.ExistingResource>>any(),
                eq(artifact.version()), eq("2.2"), eq("2.2.x"), eq("2.2.%"), eq("paimon-flink"), eq(artifact.id()), eq(artifact.id() + "-" + profile.id()));
        when(storage.resourceSize(row.storageUri())).thenReturn(12345L);
        var found = service.existingResource(profile, artifact);
        assertEquals("PRESENT", found.status());
        assertEquals(12345L, found.byteSize());
        when(storage.resourceSize(row.storageUri())).thenReturn(-1L);
        assertEquals("MISSING", service.existingResource(profile, artifact).status());
        when(storage.resourceSize(row.storageUri())).thenThrow(new java.io.IOException("offline"));
        assertEquals("UNAVAILABLE", service.existingResource(profile, artifact).status());
    }
    @Test void onlyPlatformAdminsCanPublishRuntimeDependencies() {
        doThrow(new BusinessException(403, "platform only")).when(access).requirePlatformAdmin();
        assertThrows(BusinessException.class, () -> service.start(request(catalog.profiles().get(0).id(), "PUBLISH_RUNTIME", List.of("mysql-connector-java"))));
        verifyNoInteractions(db, storage);
    }
    @Test void runtimePublicationOnlyProcessesSelectedComponents() {
        var task = service.start(request(catalog.profiles().get(0).id(), "PUBLISH_RUNTIME", List.of("mysql-connector-java")));
        assertEquals(1, task.items().size());
        assertEquals("mysql-connector-java", task.items().get(0).id());
        verify(access).requirePlatformAdmin();
    }
    @Test void persistsValidatedComponentVersionOverridesByProfile() {
        String profile = catalog.profiles().get(0).id();
        var request = new FlinkDependencyService.Request(profile, "PREPARE", List.of("mysql-connector-java"), null,
                java.util.Map.of("mysql-connector-java", "8.0.36"));
        var task = service.start(request);
        assertEquals("MySQL JDBC Driver 8.0.36", task.items().get(0).name());
        verify(db).update(contains("INSERT INTO rf_flink_dependency_component_config"),
                eq(profile), eq("mysql-connector-java"), eq("8.0.36"));
        assertThrows(BusinessException.class, () -> service.start(new FlinkDependencyService.Request(profile, "PREPARE",
                List.of("mysql-connector-java"), null, java.util.Map.of("mysql-connector-java", "../evil"))));
    }
    @Test void requestsBuiltinRuntimeSelfRestartOnlyAfterRuntimePublication() {
        String profile = catalog.profiles().get(0).id();
        when(storage.runtimeStatus(profile)).thenReturn("PUBLISHED");
        var task = service.start(request(profile, "RESTART_RUNTIME", null));
        assertEquals("RESTART_RUNTIME", task.action());
        assertEquals(1, task.items().size());
        assertEquals("内置 Flink", task.items().get(0).name());

        when(storage.runtimeStatus(profile)).thenReturn("UNPUBLISHED");
        assertThrows(BusinessException.class, () -> service.start(request(profile, "RESTART_RUNTIME", null)));
    }
    @Test void reportsThePlatformWideRuntimePublishLock() {
        when(db.update(startsWith("INSERT INTO rf_flink_dependency_task"), any(), any(), any(), any(), any()))
                .thenThrow(new DuplicateKeyException("runtime publish lock"));
        var error = assertThrows(BusinessException.class,
                () -> service.start(request(catalog.profiles().get(0).id(), "PUBLISH_RUNTIME", List.of("mysql-connector-java"))));
        assertEquals(409, error.getCode());
        assertEquals("已有平台依赖任务，请等待完成", error.getMessage());
    }
    @Test void incompleteBundleNeverReplacesPublishedManifest() throws Exception {
        var profile = catalog.profiles().get(0);
        var a = profile.components().get(0);
        var bytes = new java.io.ByteArrayOutputStream();
        try (var zip = new java.util.zip.ZipOutputStream(bytes)) {
            zip.putNextEntry(new java.util.zip.ZipEntry("META-INF/MANIFEST.MF"));
            zip.write("Manifest-Version: 1.0\n".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            zip.closeEntry();
        }
        String hash = "sha256:" + java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes.toByteArray()));
        var row = new FlinkDependencyService.Stored(1, profile.id(), a.id(), a.version(), "s3://artifacts/prepared.jar", hash, bytes.size(), "READY", java.time.LocalDateTime.now());
        doReturn(List.of(row)).when(db).query(startsWith("SELECT * FROM rf_flink_dependency_artifact WHERE tenant_id IS NULL AND profile_id=?"),
                org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<FlinkDependencyService.Stored>>any(), eq(profile.id()), eq(a.id()), eq(a.version()));
        when(storage.platformExists(row.storageUri())).thenReturn(true);
        when(storage.readPlatform(row.storageUri())).thenReturn(new java.io.ByteArrayInputStream(bytes.toByteArray()));
        when(storage.stageRuntime(profile.id(), a.filename(), hash, row.storageUri())).thenReturn("published-first.jar");
        when(db.update(startsWith("UPDATE rf_flink_dependency_task SET progress_json="), anyString(), eq("task"))).thenReturn(1);
        var progress = new java.util.ArrayList<>(profile.components().stream().map(x -> new FlinkDependencyService.Progress(x.id(), x.name(), "QUEUED", 0, "")).toList());
        org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "publishRuntime", "task", profile, profile.components(), progress);
        verify(storage).stageRuntime(profile.id(), a.filename(), hash, row.storageUri());
        verify(storage, never()).publishRuntime(anyString(), anyString());
        assertEquals("FAILED", progress.get(0).status());
        assertEquals("FAILED", progress.get(1).status());
        assertFalse(progress.get(1).message().isBlank());
    }
    @Test void rejectsEmptyPublicationSelection() {
        assertThrows(BusinessException.class, () -> service.start(request("flink-2.2.x", "PUBLISH_RUNTIME", List.of())));
        verifyNoInteractions(storage);
    }

    @Test void firstPublicationRequiresCompleteConfiguredBundle() throws Exception {
        var profile = catalog.profiles().get(0);
        var selected = profile.components().get(0);
        var progress = new java.util.ArrayList<>(List.of(new FlinkDependencyService.Progress(selected.id(), selected.name(), "QUEUED", 0, "")));
        org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "publishRuntime", "task", profile, List.of(selected), progress);
        verify(storage, never()).stageRuntime(anyString(), anyString(), anyString(), anyString());
        verify(storage, never()).publishRuntime(anyString(), anyString());
        assertEquals("FAILED", progress.get(0).status());
        assertTrue(progress.get(0).message().contains("首次发布必须"));
    }

    @Test void reusesPublishedSelectionWithoutReadingUnselectedJars() throws Exception {
        var profile = catalog.profiles().get(0);
        var selected = profile.components().get(0);
        var other = profile.components().get(1);
        String hash = "a".repeat(64);
        String selectedKey = "flink-runtime/" + profile.id() + "/" + hash + "/" + selected.filename();
        String untouched = hash + "\t" + other.filename() + "\tflink-runtime/" + profile.id() + "/" + hash + "/" + other.filename() + "\n";
        when(storage.readRuntimeManifest(profile.id())).thenReturn("rayflow-flink-runtime-v1\t2.2.x\t2\n" + hash + "\t" + selected.filename() + "\t" + selectedKey + "\n" + untouched);
        when(storage.resourceUri(selectedKey)).thenReturn("s3://artifacts/" + selectedKey);
        when(storage.resourceSize("s3://artifacts/" + selectedKey)).thenReturn(100L);
        when(db.update(startsWith("UPDATE rf_flink_dependency_task SET progress_json="), anyString(), eq("task"))).thenReturn(1);
        var progress = new java.util.ArrayList<>(List.of(new FlinkDependencyService.Progress(selected.id(), selected.name(), "QUEUED", 0, "")));
        org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "publishRuntime", "task", profile, List.of(selected), progress);
        verify(storage).publishRuntime(eq(profile.id()), contains(untouched));
        verify(storage, never()).stageRuntime(anyString(), anyString(), anyString(), anyString());
        verify(storage, never()).readPlatform(anyString());
        assertEquals("SUCCEEDED", progress.get(0).status());
    }

    @Test void profileChangesRequireAdminAndNoActiveTask() throws Exception {
        var profile = catalog.profiles().get(0);
        doThrow(new BusinessException(403, "forbidden")).when(access).requirePlatformAdmin();
        assertThrows(BusinessException.class, () -> service.saveProfile(profile, false));
        verifyNoInteractions(db, storage);
        doNothing().when(access).requirePlatformAdmin();
        when(db.queryForObject(contains("status IN ('QUEUED','RUNNING')"), eq(Long.class))).thenReturn(1L);
        assertEquals(409, assertThrows(BusinessException.class, () -> service.saveProfile(profile, false)).getCode());
        verify(storage, never()).readRuntimeManifest(anyString());
    }

    @Test void publishingRedownloadedVersionUsesItsNewChecksum() throws Exception {
        var profile = catalog.profiles().get(0);
        var artifact = profile.components().get(0);
        var bytes = new java.io.ByteArrayOutputStream();
        try (var zip = new java.util.zip.ZipOutputStream(bytes)) {
            zip.putNextEntry(new java.util.zip.ZipEntry("META-INF/MANIFEST.MF"));
            zip.write("Manifest-Version: 1.0\n".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            zip.closeEntry();
        }
        String checksum = "sha256:" + java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes.toByteArray()));
        String oldHash = "b".repeat(64);
        when(storage.readRuntimeManifest(profile.id())).thenReturn("rayflow-flink-runtime-v1\t2.2.x\t1\n" + oldHash + "\t" + artifact.filename()
                + "\tflink-runtime/" + profile.id() + "/" + oldHash + "/" + artifact.filename() + "\n");
        var row = new FlinkDependencyService.Stored(9, profile.id(), artifact.id(), artifact.version(), "s3://artifacts/prepared.jar", checksum, bytes.size(), "READY", java.time.LocalDateTime.now());
        doReturn(List.of(row)).when(db).query(startsWith("SELECT * FROM rf_flink_dependency_artifact WHERE tenant_id IS NULL AND profile_id=?"),
                org.mockito.ArgumentMatchers.<org.springframework.jdbc.core.RowMapper<FlinkDependencyService.Stored>>any(), eq(profile.id()), eq(artifact.id()), eq(artifact.version()));
        when(storage.platformExists(row.storageUri())).thenReturn(true);
        when(storage.readPlatform(row.storageUri())).thenReturn(new java.io.ByteArrayInputStream(bytes.toByteArray()));
        when(storage.stageRuntime(profile.id(), artifact.filename(), checksum, row.storageUri())).thenReturn("flink-runtime/" + profile.id() + "/" + checksum.substring(7) + "/" + artifact.filename());
        when(db.update(startsWith("UPDATE rf_flink_dependency_task SET progress_json="), anyString(), eq("task"))).thenReturn(1);
        var progress = new java.util.ArrayList<>(List.of(new FlinkDependencyService.Progress(artifact.id(), artifact.name(), "QUEUED", 0, "")));
        org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "publishRuntime", "task", profile, List.of(artifact), progress);
        verify(storage).stageRuntime(profile.id(), artifact.filename(), checksum, row.storageUri());
        verify(storage).publishRuntime(eq(profile.id()), argThat(text -> text.contains(checksum.substring(7)) && !text.contains(oldHash)));
        assertEquals("SUCCEEDED", progress.get(0).status());
    }

    @Test void editingMetadataDoesNotRequireS3Access() {
        var profile = catalog.profiles().get(0);
        assertEquals(profile, service.saveProfile(profile, false));
        verifyNoInteractions(storage);
    }

}
