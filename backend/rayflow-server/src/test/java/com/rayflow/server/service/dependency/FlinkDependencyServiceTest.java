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
    @Test void blocksUnlistedFlink23AndUnknownCoordinates() {
        assertThrows(BusinessException.class, () -> service.start(request("flink-2.3.x", "PREPARE", List.of("paimon-flink-2.3"))));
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
    @Test void taskActionsCannotChangeComponentVersions() {
        String profile = catalog.profiles().get(0).id();
        for (String action : List.of("PUBLISH", "PUBLISH_RUNTIME", "PREPARE", "REDOWNLOAD", "CHECK")) {
            assertThrows(BusinessException.class, () -> service.start(new FlinkDependencyService.Request(profile, action,
                    List.of("mysql-connector-java"), null, java.util.Map.of("mysql-connector-java", "8.0.36"))));
        }
        var task = service.start(new FlinkDependencyService.Request(profile, "PUBLISH_RUNTIME",
                List.of("mysql-connector-java"), null, java.util.Map.of("mysql-connector-java", "8.0.27")));
        assertEquals("MySQL JDBC Driver 8.0.27", task.items().get(0).name());
        verify(db, never()).update(contains("INSERT INTO rf_flink_dependency_component_config"), any(Object[].class));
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

    @Test void resourcePublicationAllowsPartialFirstSelectionButRejectsEmptySelection() {
        var task = service.start(request("flink-2.2.x", "PUBLISH", List.of("mysql-connector-java")));
        assertEquals(1, task.items().size());
        assertEquals("PUBLISH", task.action());
        assertThrows(BusinessException.class, () -> service.start(request("flink-2.2.x", "PUBLISH", List.of())));
        verifyNoInteractions(storage);
    }

    @Test void resourcePublicationRequiresPlatformAdmin() {
        doThrow(new BusinessException(403, "forbidden")).when(access).requirePlatformAdmin();
        assertThrows(BusinessException.class, () -> service.start(request("flink-2.2.x", "PUBLISH", List.of("mysql-connector-java"))));
        verifyNoInteractions(db, storage);
    }

    @Test void publicationReusesVerifiedResourceIdAndUriWithoutCreatingACopy() throws Exception {
        var profile = catalog.profiles().get(0);
        var artifact = profile.components().get(0);
        byte[] bytes = validJar();
        String checksum = "sha256:" + java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
        var resource = new FlinkDependencyResourceRegistry.Resource(123, "s3://artifacts/original.jar", checksum);
        doReturn(List.of(resource)).when(db).query(startsWith("SELECT id,storage_uri,checksum FROM rf_flink_jar_resource"), any(org.springframework.jdbc.core.RowMapper.class), any(Object[].class));
        when(storage.readResource(resource.storageUri())).thenReturn(new java.io.ByteArrayInputStream(bytes));
        String message = org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "publishResource", profile, artifact, (java.util.function.LongConsumer) ignored -> { });
        assertTrue(message.contains("#123"));
        verify(storage, never()).stageComponent(anyString(), anyString(), anyString(), anyString());
        verify(storage, never()).publishRuntime(anyString(), anyString());
        verify(db, never()).update(anyString(), any(Object[].class));
    }

    @Test void corruptRegisteredResourceNeverRepointsOldReferences() throws Exception {
        var profile = catalog.profiles().get(0);
        var artifact = profile.components().get(0);
        var resource = new FlinkDependencyResourceRegistry.Resource(123, "s3://artifacts/original.jar", "sha256:" + "a".repeat(64));
        doReturn(List.of(resource)).when(db).query(startsWith("SELECT id,storage_uri,checksum FROM rf_flink_jar_resource"), any(org.springframework.jdbc.core.RowMapper.class), any(Object[].class));
        when(storage.readResource(resource.storageUri())).thenReturn(new java.io.ByteArrayInputStream(new byte[]{1}));
        assertThrows(BusinessException.class, () -> org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "publishResource", profile, artifact, (java.util.function.LongConsumer) ignored -> { }));
        verify(db, never()).update(anyString(), any(Object[].class));
    }

    @Test void customRegisteredResourceRemainsCheckableWithoutPreparedFilesOrRuntimeManifest() throws Exception {
        var profile = catalog.profiles().get(0);
        var artifact = new FlinkDependencyCatalog.Artifact("custom", "Custom", "org.example", "1.0.0", "FLINK_LIB", "custom");
        byte[] bytes = validJar();
        String checksum = "sha256:" + java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
        var resource = new FlinkDependencyResourceRegistry.Resource(123, "s3://artifacts/custom.jar", checksum);
        doReturn(List.of(resource)).when(db).query(startsWith("SELECT id,storage_uri,checksum FROM rf_flink_jar_resource"), any(org.springframework.jdbc.core.RowMapper.class), any(Object[].class));
        when(storage.resourceSize(resource.storageUri())).thenReturn(3L);
        when(storage.readResource(resource.storageUri())).thenReturn(new java.io.ByteArrayInputStream(bytes));
        String result = org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "execute", profile, artifact, "CHECK", (java.util.function.LongConsumer) ignored -> { });
        assertEquals("已有资源完整性校验通过", result);
        verify(storage, never()).readRuntimeManifest(anyString());
    }

    @Test void publishesPreparedComponentAndRegistersOnlyVerifiedSnapshot() throws Exception {
        var profile = catalog.profiles().get(0);
        var artifact = profile.components().get(0);
        byte[] bytes = validJar();
        String checksum = "sha256:" + java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
        var row = new FlinkDependencyService.Stored(1, profile.id(), artifact.id(), artifact.version(), "s3://artifacts/prepared.jar", checksum, bytes.length, "READY", java.time.LocalDateTime.now());
        doReturn(List.of(row)).when(db).query(startsWith("SELECT * FROM rf_flink_dependency_artifact WHERE tenant_id IS NULL AND profile_id=?"), any(org.springframework.jdbc.core.RowMapper.class), any(Object[].class));
        var registered = new FlinkDependencyResourceRegistry.Resource(321, "s3://artifacts/flink-components/verified.jar", checksum);
        doReturn(List.of(), List.of(), List.of(registered)).when(db).query(startsWith("SELECT id,storage_uri,checksum FROM rf_flink_jar_resource"), any(org.springframework.jdbc.core.RowMapper.class), any(Object[].class));
        when(db.queryForObject(startsWith("SELECT count(*) FROM rf_flink_jar_resource"), eq(Long.class), any(Object[].class))).thenReturn(0L);
        when(storage.platformExists(row.storageUri())).thenReturn(true);
        when(storage.readPlatform(row.storageUri())).thenReturn(new java.io.ByteArrayInputStream(bytes));
        when(storage.stageComponent(profile.id(), artifact.filename(), checksum, row.storageUri())).thenReturn("flink-components/verified.jar");
        when(storage.resourceUri("flink-components/verified.jar")).thenReturn(registered.storageUri());
        String result = org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "publishResource", profile, artifact, (java.util.function.LongConsumer) ignored -> { });
        assertTrue(result.contains("#321"));
        verify(db).update(startsWith("INSERT INTO rf_flink_jar_resource"), eq("paimon-flink"), eq(artifact.version()), eq("2.2.x"), eq(registered.storageUri()), eq(checksum), eq("FLINK_LIB"), eq(artifact.purpose()));
        verify(storage, never()).publishRuntime(anyString(), anyString());
        verify(storage, never()).readRuntimeManifest(anyString());
    }

    @Test void failedSnapshotNeverRegistersResource() throws Exception {
        var profile = catalog.profiles().get(0);
        var artifact = profile.components().get(0);
        String hash = "a".repeat(64);
        String key = "flink-runtime/" + profile.id() + "/" + hash + "/" + artifact.filename();
        when(storage.readRuntimeManifest(profile.id())).thenReturn("rayflow-flink-runtime-v1\t2.2.x\t1\n" + hash + "\t" + artifact.filename() + "\t" + key + "\n");
        when(storage.resourceUri(key)).thenReturn("s3://artifacts/" + key);
        when(storage.stageComponent(anyString(), anyString(), anyString(), anyString())).thenThrow(new IllegalStateException("snapshot verification failed"));
        assertThrows(IllegalStateException.class, () -> org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "publishResource", profile, artifact, (java.util.function.LongConsumer) ignored -> { }));
        verify(db, never()).update(startsWith("INSERT INTO rf_flink_jar_resource"), any(Object[].class));
        verify(storage, never()).publishRuntime(anyString(), anyString());
    }

    private static byte[] validJar() throws java.io.IOException {
        var bytes = new java.io.ByteArrayOutputStream();
        try (var zip = new java.util.zip.ZipOutputStream(bytes)) {
            zip.putNextEntry(new java.util.zip.ZipEntry("META-INF/MANIFEST.MF"));
            zip.write("Manifest-Version: 1.0\n".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            zip.closeEntry();
        }
        return bytes.toByteArray();
    }

    @Test void presetVersionLinesCannotBeDeleted() {
        assertThrows(BusinessException.class, () -> service.deleteProfile("flink-2.2.x"));
        verifyNoInteractions(storage);
        verify(db, never()).update(startsWith("DELETE FROM rf_flink_dependency_profile"), any(Object[].class));
    }

    @Test void unusedCustomLineCanBeDeletedWithoutDeletingAnyFiles() throws Exception {
        customDeletionService();
        when(db.update("DELETE FROM rf_flink_dependency_profile WHERE profile_id=?", "flink-2.4.x")).thenReturn(1);
        service.deleteProfile("flink-2.4.x");
        verify(access).requirePlatformAdmin();
        verify(db).update("DELETE FROM rf_flink_dependency_profile WHERE profile_id=?", "flink-2.4.x");
        verify(db).update("DELETE FROM rf_flink_dependency_component_config WHERE profile_id=?", "flink-2.4.x");
        verify(storage, never()).deletePlatform(anyString());
    }

    @Test void customLineWithHistoryOrManifestCannotBeDeleted() throws Exception {
        customDeletionService();
        when(db.queryForObject("SELECT count(*) FROM rf_flink_dependency_task WHERE profile_id=?", Long.class, "flink-2.4.x")).thenReturn(1L);
        assertThrows(BusinessException.class, () -> service.deleteProfile("flink-2.4.x"));
        verifyNoInteractions(storage);
        when(db.queryForObject("SELECT count(*) FROM rf_flink_dependency_task WHERE profile_id=?", Long.class, "flink-2.4.x")).thenReturn(0L);
        when(storage.readRuntimeManifest("flink-2.4.x")).thenReturn("published manifest");
        assertThrows(BusinessException.class, () -> service.deleteProfile("flink-2.4.x"));
        verify(db, never()).update(startsWith("DELETE"), any(Object[].class));
    }

    @Test void cannotDeleteCustomLineWhenStorageIsUnavailable() throws Exception {
        customDeletionService();
        when(storage.readRuntimeManifest("flink-2.4.x")).thenThrow(new java.io.IOException("offline"));
        assertThrows(BusinessException.class, () -> service.deleteProfile("flink-2.4.x"));
        verify(db, never()).update(startsWith("DELETE"), any(Object[].class));
    }

    @Test void shutdownOnlyInterruptsTasksClaimedByThisProcessAndFinishesTheirItems() {
        @SuppressWarnings("unchecked")
        var owned = (java.util.Set<String>) org.springframework.test.util.ReflectionTestUtils.getField(service, "activeTaskIds");
        owned.add("owned-task");
        service.stop();
        verify(db).update(contains("jsonb_array_elements"), contains("服务停止"), eq("owned-task"));
        clearInvocations(db);
        service.dispatch();
        verifyNoInteractions(db);
        owned.clear();
    }

    @Test void staleTaskRecoveryFinishesItemStatusesAsWellAsTheParentTask() {
        when(db.queryForList(anyString())).thenReturn(List.of());
        service.dispatch();
        verify(db).update(contains("INTERVAL '10 minutes'"), contains("任务心跳超时"));
    }

    private void customDeletionService() {
        service.stop();
        catalog = mock(FlinkDependencyCatalog.class);
        when(catalog.require("flink-2.4.x")).thenReturn(new FlinkDependencyCatalog.Profile("flink-2.4.x", "2.4.x", "2.4.0", "Flink 2.4.x", true, "", List.of()));
        when(db.queryForObject(anyString(), eq(Long.class), any(Object[].class))).thenReturn(0L);
        service = new FlinkDependencyService(db, new ObjectMapper(), access, catalog, mock(FlinkDependencyDownloader.class), storage, runtimeControl);
    }

    @Test void taskLookupRequiresPlatformAdmin() {
        doThrow(new BusinessException(403, "forbidden")).when(access).requirePlatformAdmin();
        assertThrows(BusinessException.class, () -> service.task("task"));
        verifyNoInteractions(db);
    }

    @Test void restartFailureIsRecordedAsFailedInsteadOfSuccess() throws Exception {
        var profile = catalog.profiles().get(0);
        var artifact = profile.components().get(0);
        var manifest = new FlinkRuntimeManifest();
        String checksum = "a".repeat(64);
        manifest.replace(profile, artifact, new FlinkRuntimeManifest.Entry(checksum, artifact.filename(),
                "flink-runtime/" + profile.id() + "/" + checksum + "/" + artifact.filename()));
        when(storage.readRuntimeManifest(profile.id())).thenReturn(manifest.render(profile));
        when(runtimeControl.restart(eq(profile.id()), matches("[a-f0-9]{64}"), eq(profile.minimumFlinkVersion()), any())).thenThrow(new IllegalStateException("旧容器需升级"));
        var request = request(profile.id(), "RESTART_RUNTIME", List.of());
        var progress = List.of(new FlinkDependencyService.Progress("runtime", "内置 Flink", "QUEUED", 0, ""));
        org.springframework.test.util.ReflectionTestUtils.invokeMethod(service, "run", "restart-task", new ObjectMapper().writeValueAsString(request), new ObjectMapper().writeValueAsString(progress));
        verify(db).update(contains("SET status='FAILED'"), contains("旧容器需升级"), eq("restart-task"));
        verify(db, never()).update(contains("SET status='SUCCEEDED'"), any(), any());
    }
}
