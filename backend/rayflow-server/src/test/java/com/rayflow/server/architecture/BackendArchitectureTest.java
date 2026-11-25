package com.rayflow.server.architecture;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

class BackendArchitectureTest {

    private static final Pattern PACKAGE_DECLARATION = Pattern.compile("(?m)^\\s*package\\s+([\\w.]+)\\s*;");
    private static final Pattern RAYFLOW_IMPORT = Pattern.compile("(?m)^\\s*import\\s+(?:static\\s+)?(com\\.rayflow\\.[\\w.]+)");
    private static final Pattern PACKAGE_NAME = Pattern.compile("[a-z][a-z0-9]*(\\.[a-z][a-z0-9]*)*");
    private static final Pattern TYPE_FILE_NAME = Pattern.compile("[A-Z][A-Za-z0-9]*\\.java");
    private static final String COMMON_PACKAGE = "com.rayflow.common.";
    private static final String FLINK_CLIENT_PACKAGE = "com.rayflow.flink.client.";
    private static final String SQL_RUNNER_PACKAGE = "com.rayflow.flink.sqlrunner.";
    private static final String SERVER_PACKAGE = "com.rayflow.server.";

    private static final List<Module> MODULES = List.of(
            new Module("rayflow-common", COMMON_PACKAGE, List.of()),
            new Module("rayflow-flink-core", FLINK_CLIENT_PACKAGE, List.of(COMMON_PACKAGE)),
            new Module("rayflow-flink-sql-runner", SQL_RUNNER_PACKAGE, List.of()),
            new Module("rayflow-server", SERVER_PACKAGE, List.of(COMMON_PACKAGE, FLINK_CLIENT_PACKAGE)));

    @Test
    void productionSourcesFollowPackageNamingAndModuleBoundaries() throws IOException {
        Path backend = backendDirectory();
        List<String> violations = new ArrayList<>();

        for (Module module : MODULES) {
            Path sources = backend.resolve(module.name()).resolve("src/main/java");
            try (var paths = Files.walk(sources)) {
                for (Path file : paths.filter(p -> Files.isRegularFile(p) && p.toString().endsWith(".java")).sorted().toList()) {
                    inspectSource(module, sources, file, violations);
                }
            }
        }

        assertThat(violations).isEmpty();
    }

    private static void inspectSource(Module module, Path sources, Path file, List<String> violations) throws IOException {
        Path relativePath = sources.relativize(file);
        String location = module.name() + "/" + relativePath;
        String fileName = file.getFileName().toString();
        if (fileName.equals("module-info.java")) return;
        if (!fileName.equals("package-info.java") && !TYPE_FILE_NAME.matcher(fileName).matches()) {
            violations.add(location + " must use a PascalCase Java filename");
        }

        String content = Files.readString(file);
        Path packageDirectory = relativePath.getParent();
        String expectedPackage = packageDirectory == null ? ""
                : packageDirectory.toString().replace(file.getFileSystem().getSeparator(), ".");
        var declaration = PACKAGE_DECLARATION.matcher(content);
        if (!declaration.find() || !expectedPackage.equals(declaration.group(1))
                || !PACKAGE_NAME.matcher(expectedPackage).matches()
                || !(expectedPackage + ".").startsWith(module.packagePrefix())) {
            violations.add(location + " must declare its lowercase package " + expectedPackage + " within " + module.packagePrefix());
        }

        var imports = RAYFLOW_IMPORT.matcher(content);
        while (imports.find()) {
            String imported = imports.group(1);
            if (!imported.startsWith(module.packagePrefix()) && module.dependencies().stream().noneMatch(imported::startsWith)) {
                violations.add(location + " imports " + imported + " across a module boundary");
            }
        }
    }

    private static Path backendDirectory() {
        for (Path dir = Path.of("").toAbsolutePath(); dir != null; dir = dir.getParent()) {
            if (Files.isRegularFile(dir.resolve("rayflow-server/pom.xml"))) return dir;
            if (Files.isRegularFile(dir.resolve("backend/rayflow-server/pom.xml"))) return dir.resolve("backend");
        }
        throw new IllegalStateException("Cannot locate the backend Maven reactor");
    }

    private record Module(String name, String packagePrefix, List<String> dependencies) {
    }
}
