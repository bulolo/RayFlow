package com.rayflow.server.service.dependency;

import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class FlinkRuntimeManifestTest {
    private final FlinkDependencyCatalog.Profile profile = FlinkDependencyCatalog.defaults().get(0);
    private final String hash = "a".repeat(64);
    private String row(String filename) { return hash + "\t" + filename + "\tflink-runtime/" + profile.id() + "/" + hash + "/" + filename + "\n"; }

    @Test void selectedVersionReplacesOldVersionAndPreservesUnselectedEntries() {
        var mysql = profile.components().stream().filter(a -> a.id().equals("mysql-connector-java")).findFirst().orElseThrow();
        String untouched = row("paimon-flink-action-1.4.0.jar");
        var manifest = FlinkRuntimeManifest.parse("rayflow-flink-runtime-v1\t2.2.x\t2\n" + row(mysql.filename()) + untouched, profile);
        var updated = mysql.withVersion("8.0.36");
        manifest.replace(profile, updated, new FlinkRuntimeManifest.Entry(hash, updated.filename(), "flink-runtime/" + profile.id() + "/" + hash + "/" + updated.filename()));
        String result = manifest.render(profile);
        assertTrue(result.startsWith("rayflow-flink-runtime-v1\t2.2.x\t2\t2.2.1\n"));
        assertTrue(result.contains(untouched));
        assertTrue(result.contains(updated.filename()));
        assertFalse(result.contains(mysql.filename()));
    }

    @Test void acceptsPreviousPatchProfileWithoutDroppingItsObjects() {
        String entry = row("mysql-connector-java-8.0.27.jar").replace("flink-2.2.x", "flink-2.2.1");
        var manifest = FlinkRuntimeManifest.parse("rayflow-flink-runtime-v1\t2.2.1\t1\n" + entry, profile);
        assertTrue(manifest.render(profile).contains(entry));
    }

    @Test void rejectsBrokenCountsForeignPathsAndDuplicateNames() {
        String entry = row("mysql-connector-java-8.0.27.jar");
        for (String text : List.of("rayflow-flink-runtime-v1\t2.2.x\t2\n" + entry,
                "rayflow-flink-runtime-v1\t2.2.x\t2\n" + entry + entry,
                "rayflow-flink-runtime-v1\t2.2.x\t2\n" + entry + entry.replace("8.0.27", "8.0.36"),
                "rayflow-flink-runtime-v1\t2.2.x\t1\n" + entry.replace("flink-runtime/flink-2.2.x", "flink-runtime/flink-2.4.x"))) {
            assertThrows(IllegalStateException.class, () -> FlinkRuntimeManifest.parse(text, profile));
        }
    }

    @Test void aNewProfileCanPublishOnlyOneSelectedComponent() {
        var manifest = FlinkRuntimeManifest.parse(null, profile);
        var artifact = profile.components().get(0);
        manifest.replace(profile, artifact, new FlinkRuntimeManifest.Entry(hash, artifact.filename(), "flink-runtime/" + profile.id() + "/" + hash + "/" + artifact.filename()));
        assertTrue(manifest.render(profile).startsWith("rayflow-flink-runtime-v1\t2.2.x\t1\t2.2.1\n"));
    }
}
