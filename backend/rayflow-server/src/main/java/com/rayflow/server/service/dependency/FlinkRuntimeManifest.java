package com.rayflow.server.service.dependency;

import java.util.*;
import java.util.regex.Pattern;

/** The S3 pointer is the source of truth; preserve unselected content-addressed entries. */
final class FlinkRuntimeManifest {
    record Entry(String checksum, String filename, String key) { }
    private final LinkedHashMap<String, Entry> entries = new LinkedHashMap<>();

    static FlinkRuntimeManifest parse(String text, FlinkDependencyCatalog.Profile profile) {
        var result = new FlinkRuntimeManifest();
        if (text == null) return result;
        List<String> lines = text.lines().toList();
        if (lines.isEmpty()) throw invalid();
        String[] header = lines.get(0).split("\t", -1);
        boolean legacy = profile.id().equals("flink-2.2.x");
        if ((header.length != 3 && header.length != 4) || !header[0].equals("rayflow-flink-runtime-v1")
                || !(header[1].equals(profile.flinkVersion()) || legacy && header[1].equals("2.2.1"))
                || !header[2].matches("[1-9][0-9]{0,2}") || Integer.parseInt(header[2]) > 100
                || lines.size() != Integer.parseInt(header[2]) + 1) throw invalid();
        if (header.length == 4 && (!header[3].matches("[0-9]+\\.[0-9]+\\.[0-9]+")
                || !header[3].startsWith(profile.flinkVersion().substring(0, profile.flinkVersion().length() - 1)))) throw invalid();
        for (String line : lines.subList(1, lines.size())) {
            String[] fields = line.split("\t", -1);
            if (fields.length != 3 || !fields[0].matches("[a-f0-9]{64}")
                    || !fields[1].matches("[a-zA-Z0-9._+-]+\\.jar") || fields[1].contains("..")) throw invalid();
            String suffix = "/" + fields[0] + "/" + fields[1];
            if (!(fields[2].equals("flink-runtime/" + profile.id() + suffix)
                    || legacy && fields[2].equals("flink-runtime/flink-2.2.1" + suffix))) throw invalid();
            if (result.entries.put(fields[1], new Entry(fields[0], fields[1], fields[2])) != null) throw invalid();
        }
        Set<String> componentIds = new HashSet<>();
        for (Entry entry : result.entries.values()) {
            String id = result.componentId(profile, entry);
            if (id != null && !componentIds.add(id)) throw invalid();
        }
        return result;
    }

    Entry find(FlinkDependencyCatalog.Artifact artifact) { return entries.get(artifact.filename()); }

    Entry forComponent(FlinkDependencyCatalog.Profile profile, String id) {
        return entries.values().stream().filter(e -> id.equals(componentId(profile, e))).findFirst().orElse(null);
    }

    boolean containsComponent(FlinkDependencyCatalog.Profile profile, String id) {
        return forComponent(profile, id) != null;
    }

    void replace(FlinkDependencyCatalog.Profile profile, FlinkDependencyCatalog.Artifact artifact, Entry entry) {
        entries.values().removeIf(e -> artifact.id().equals(componentId(profile, e)));
        entries.put(entry.filename(), entry);
    }

    private String componentId(FlinkDependencyCatalog.Profile profile, Entry entry) {
        return profile.components().stream().sorted(Comparator.comparingInt((FlinkDependencyCatalog.Artifact a) -> a.id().length()).reversed())
                .filter(a -> entry.filename().matches(Pattern.quote(a.id()) + "-[0-9][A-Za-z0-9._+-]*\\.jar"))
                .map(FlinkDependencyCatalog.Artifact::id).findFirst().orElse(null);
    }

    String render(FlinkDependencyCatalog.Profile profile) {
        if (entries.isEmpty() || entries.size() > 100) throw invalid();
        StringBuilder result = new StringBuilder("rayflow-flink-runtime-v1\t" + profile.flinkVersion() + "\t" + entries.size()
                + "\t" + profile.minimumFlinkVersion() + "\n");
        entries.values().forEach(e -> result.append(e.checksum()).append('\t').append(e.filename()).append('\t').append(e.key()).append('\n'));
        return result.toString();
    }

    private static IllegalStateException invalid() {
        return new IllegalStateException("已发布运行时清单不合法，未覆盖原清单");
    }
}
