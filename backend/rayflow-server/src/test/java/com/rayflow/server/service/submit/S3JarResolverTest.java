package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class S3JarResolverTest {
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void keepsCompleteFilesAndRemovesPartialDownloads(boolean truncated) throws Exception {
        String objectName = "resolver-test-" + UUID.randomUUID();
        byte[] contents = {1, 2, 3};
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/artifacts/" + objectName, exchange -> {
            exchange.getResponseHeaders().set("Connection", "close");
            exchange.sendResponseHeaders(200, contents.length + (truncated ? 2 : 0));
            exchange.getResponseBody().write(contents);
            exchange.close();
        });
        server.start();
        try {
            String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
            var resolver = new S3JarResolver(new RayflowArtifactProperties(new RayflowArtifactProperties.S3(
                    endpoint, null, "test-access", "test-secret", "artifacts", null, "us-east-1", true)));
            String uri = "s3://artifacts/" + objectName;

            if (truncated) {
                var failure = assertThrows(BusinessException.class, () -> resolver.downloadToTempFile(uri));
                assertEquals(400, failure.getHttpStatus());
                assertTrue(failure.getMessage().startsWith("下载 JAR 资源失败"));
                assertTrue(downloadsFor(objectName).isEmpty());
            } else {
                Path downloaded = resolver.downloadToTempFile(uri);
                assertArrayEquals(contents, Files.readAllBytes(downloaded));
            }
        } finally {
            server.stop(0);
            for (Path file : downloadsFor(objectName)) {
                Files.deleteIfExists(file);
            }
        }
    }

    private static List<Path> downloadsFor(String objectName) throws Exception {
        try (var files = Files.list(Path.of(System.getProperty("java.io.tmpdir")))) {
            return files.filter(path -> {
                String name = path.getFileName().toString();
                return name.startsWith("rayflow-job-") && name.endsWith("-" + objectName);
            }).toList();
        }
    }
}
