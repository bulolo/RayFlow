package com.rayflow.server.service.dependency;

import com.rayflow.common.exception.BusinessException;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;

/** Immutable resource registrations: publishing never repoints a JAR referenced by a job. */
final class FlinkDependencyResourceRegistry {
    record Resource(long id, String storageUri, String checksum) { }
    private final JdbcTemplate db;

    FlinkDependencyResourceRegistry(JdbcTemplate db) { this.db = db; }

    Resource find(FlinkDependencyCatalog.Profile profile, FlinkDependencyCatalog.Artifact artifact, String checksum) {
        String base = managedName(profile, artifact);
        String legacy = legacyName(profile, artifact);
        List<Resource> rows = db.query("""
                SELECT id,storage_uri,checksum FROM rf_flink_jar_resource
                WHERE deleted=0 AND status='ACTIVE' AND resource_scope='PLATFORM'
                  AND resource_version=? AND (compatible_flink_version IN (?,?) OR compatible_flink_version LIKE ?)
                  AND load_target=? AND (resource_name=? OR starts_with(resource_name,?) OR resource_name IN (?,?,?))
                  AND (CAST(? AS text) IS NULL OR checksum=?)
                ORDER BY id DESC
                """, (rs, n) -> new Resource(rs.getLong("id"), rs.getString("storage_uri"), rs.getString("checksum")),
                artifact.version(), profile.flinkVersion(), line(profile), line(profile) + ".%",
                loadTarget(artifact), base, base + "-", legacy, legacy.isEmpty() ? "" : artifact.id(),
                legacy.isEmpty() ? "" : artifact.id() + "-" + profile.id(), checksum, checksum);
        return rows.isEmpty() ? null : rows.get(0);
    }

    Resource register(FlinkDependencyCatalog.Profile profile, FlinkDependencyCatalog.Artifact artifact,
                      String uri, String checksum) {
        Resource existing = find(profile, artifact, checksum);
        if (existing != null) return existing;
        // Include coordinates and content in the name: another version line/group or changed
        // bytes under the same Maven version must not overwrite a previously selected resource.
        String name = managedName(profile, artifact) + "-" + digest(checksum).substring(0, 16);
        String legacy = legacyName(profile, artifact);
        if (!legacy.isEmpty() && db.queryForObject("SELECT count(*) FROM rf_flink_jar_resource WHERE deleted=0 AND resource_scope='PLATFORM' AND resource_name=? AND resource_version=?", Long.class, legacy, artifact.version()) == 0) {
            name = legacy;
        }
        String purpose = artifact.purpose() == null ? "" : artifact.purpose();
        db.update("""
                INSERT INTO rf_flink_jar_resource(resource_name,resource_version,compatible_flink_version,
                    storage_uri,checksum,status,resource_scope,load_target,purpose)
                VALUES (?,?,?,?,?,'ACTIVE','PLATFORM',?,?)
                ON CONFLICT (resource_name,resource_version) WHERE deleted=0 AND resource_scope='PLATFORM'
                DO NOTHING
                """, name, artifact.version(), profile.flinkVersion(), uri, checksum, loadTarget(artifact),
                purpose.substring(0, Math.min(256, purpose.length())));
        Resource registered = find(profile, artifact, checksum);
        if (registered == null) throw new BusinessException(409, "依赖资源名称冲突，请检查资源中心，已有记录未修改");
        return registered;
    }

    private static String managedName(FlinkDependencyCatalog.Profile profile, FlinkDependencyCatalog.Artifact artifact) {
        String coordinate = artifact.groupId() + ":" + artifact.id() + ":" + profile.id();
        return artifact.id().substring(0, Math.min(70, artifact.id().length())) + "-" + profile.id()
                + "-" + digest(coordinate).substring(0, 16);
    }

    private static String legacyName(FlinkDependencyCatalog.Profile profile, FlinkDependencyCatalog.Artifact artifact) {
        boolean known = FlinkDependencyCatalog.defaults().stream().flatMap(p -> p.components().stream())
                .anyMatch(a -> a.id().equals(artifact.id()) && a.groupId().equals(artifact.groupId()));
        if (!known) return "";
        return artifact.id().equals("paimon-flink-" + line(profile)) ? "paimon-flink" : artifact.id();
    }

    private static String loadTarget(FlinkDependencyCatalog.Artifact artifact) {
        // Paimon Action is a main JAR in Application, even though the built-in runtime loads it in lib.
        return artifact.groupId().equals("org.apache.paimon") && artifact.id().equals("paimon-flink-action")
                ? "USER_LIB" : artifact.loadTarget();
    }

    private static String line(FlinkDependencyCatalog.Profile profile) {
        return profile.flinkVersion().substring(0, profile.flinkVersion().lastIndexOf('.'));
    }

    private static String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
}
