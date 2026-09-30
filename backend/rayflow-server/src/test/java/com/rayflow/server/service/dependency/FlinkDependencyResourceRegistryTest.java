package com.rayflow.server.service.dependency;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FlinkDependencyResourceRegistryTest {
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final FlinkDependencyResourceRegistry registry = new FlinkDependencyResourceRegistry(db);
    private final FlinkDependencyCatalog.Profile profile = FlinkDependencyCatalog.defaults().get(0);
    private final String checksum = "sha256:" + "a".repeat(64);

    @Test void reusesIdAndUriWithoutUpdatingExistingResource() {
        var existing = new FlinkDependencyResourceRegistry.Resource(123, "s3://artifacts/old.jar", checksum);
        doReturn(List.of(existing)).when(db).query(anyString(), any(RowMapper.class), any(Object[].class));
        var found = registry.register(profile, profile.components().get(0), "s3://artifacts/new-copy.jar", checksum);
        assertEquals(existing, found);
        verify(db, never()).update(anyString(), any(Object[].class));
    }

    @Test void lookupRestrictsScopeVersionLineLoadTargetAndChecksum() {
        registry.find(profile, profile.components().get(0), checksum);
        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<Object[]> args = ArgumentCaptor.forClass(Object[].class);
        verify(db).query(sql.capture(), any(RowMapper.class), args.capture());
        assertTrue(sql.getValue().contains("deleted=0 AND status='ACTIVE' AND resource_scope='PLATFORM'"));
        assertTrue(sql.getValue().contains("load_target=?"));
        assertEquals(profile.components().get(0).version(), args.getValue()[0]);
        assertEquals("2.2.x", args.getValue()[1]);
        assertEquals("2.2.%", args.getValue()[3]);
        assertEquals(checksum, args.getValue()[11]);
        assertEquals("paimon-flink", args.getValue()[7]);
    }

    @Test void customCoordinatesAndFlinkLinesHaveDistinctBoundedResourceNames() {
        String first = registeredName("org.first", "flink-2.2.x", "2.2.x", "a".repeat(128), checksum);
        String otherGroup = registeredName("org.second", "flink-2.2.x", "2.2.x", "a".repeat(128), checksum);
        String otherLine = registeredName("org.first", "flink-2.3.x", "2.3.x", "a".repeat(128), checksum);
        String otherBytes = registeredName("org.first", "flink-2.2.x", "2.2.x", "a".repeat(128), "sha256:" + "b".repeat(64));
        assertTrue(first.length() <= 128);
        assertNotEquals(first, otherGroup);
        assertNotEquals(first, otherLine);
        assertNotEquals(first, otherBytes);
    }

    private String registeredName(String group, String id, String version, String artifactId, String hash) {
        reset(db);
        var artifact = new FlinkDependencyCatalog.Artifact(artifactId, "Custom", group, "1.0.0", "FLINK_LIB", "purpose");
        var p = new FlinkDependencyCatalog.Profile(id, version, version.replace("x", "1"), id, true, "", List.of(artifact));
        doReturn(List.of(), List.of(new FlinkDependencyResourceRegistry.Resource(5, "s3://artifacts/new.jar", hash)))
                .when(db).query(anyString(), any(RowMapper.class), any(Object[].class));
        registry.register(p, artifact, "s3://artifacts/new.jar", hash);
        ArgumentCaptor<Object[]> args = ArgumentCaptor.forClass(Object[].class);
        verify(db).update(startsWith("INSERT INTO rf_flink_jar_resource"), args.capture());
        verify(db, never()).update(startsWith("UPDATE"), any(Object[].class));
        return (String) args.getValue()[0];
    }

    @Test void paimonActionIsRegisteredAsMainJarWithoutChangingRuntimeLoadTarget() {
        var action = profile.components().stream().filter(a -> a.id().equals("paimon-flink-action")).findFirst().orElseThrow();
        registry.find(profile, action, checksum);
        ArgumentCaptor<Object[]> args = ArgumentCaptor.forClass(Object[].class);
        verify(db).query(anyString(), any(RowMapper.class), args.capture());
        assertEquals("USER_LIB", args.getValue()[4]);
        assertEquals("FLINK_LIB", action.loadTarget());
    }
}
