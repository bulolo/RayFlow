package com.rayflow.server.service.dependency;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.*;
import static org.junit.jupiter.api.Assertions.*;

class FlinkDependencyDownloaderTest {
    private HttpServer server;
    private byte[] jar;
    private String checksum;
    private boolean redirect;
    private final AtomicInteger downloads = new AtomicInteger();
    private final FlinkDependencyCatalog.Artifact artifact = new FlinkDependencyCatalog.Artifact("fixture", "Fixture", "test", "1.0", "FLINK_LIB", "测试运行时依赖");

    @BeforeEach void setup() throws Exception {
        jar = jar();
        checksum = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(jar));
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            byte[] body;
            int status;
            if (path.endsWith(".sha512")) { body = new byte[0]; status = 404; }
            else if (path.endsWith(".sha256")) { body = checksum.getBytes(StandardCharsets.US_ASCII); status = 200; }
            else if (path.endsWith(".jar")) {
                downloads.incrementAndGet(); body = jar; status = redirect ? 302 : 200;
                if (redirect) exchange.getResponseHeaders().set("Location", "http://127.0.0.1:1/private");
            } else { body = new byte[0]; status = 404; }
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
    }
    @AfterEach void stop() { server.stop(0); }
    private FlinkDependencyDownloader downloader() { return new FlinkDependencyDownloader(URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/")); }
    static byte[] jar() throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(output)) {
            zip.putNextEntry(new ZipEntry("test.txt")); zip.write("verified contents".getBytes(StandardCharsets.UTF_8)); zip.closeEntry();
        }
        return output.toByteArray();
    }
    @Test void downloadsAgainstOfficialHashAndDeletesTemporaryFile() throws Exception {
        java.nio.file.Path path;
        try (var result = downloader().download(artifact, ignored -> {})) {
            path = result.path();
            assertArrayEquals(jar, Files.readAllBytes(path));
            assertEquals("sha256:" + checksum, result.checksum());
            assertEquals(jar.length, result.size());
        }
        assertFalse(Files.exists(path));
    }
    @Test void rejectsChecksumMismatch() {
        checksum = "0".repeat(64);
        assertTrue(assertThrows(IOException.class, () -> downloader().download(artifact, ignored -> {})).getMessage().contains("不匹配"));
    }
    @Test void rejectsInvalidChecksumBeforeDownloading() {
        checksum = "not-a-hash";
        assertThrows(IOException.class, () -> downloader().download(artifact, ignored -> {}));
        assertEquals(0, downloads.get());
    }
    @Test void rejectsNonJarEvenWithMatchingHash() throws Exception {
        jar = "<html>upstream error</html>".getBytes(StandardCharsets.UTF_8);
        checksum = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(jar));
        assertTrue(assertThrows(IOException.class, () -> downloader().download(artifact, ignored -> {})).getMessage().contains("JAR"));
    }
    @Test void doesNotFollowRedirects() {
        redirect = true;
        assertTrue(assertThrows(IOException.class, () -> downloader().download(artifact, ignored -> {})).getMessage().contains("302"));
    }
    @Test void rejectsMissingZipDirectoryEvenWhenEntriesAreIntact() throws Exception {
        byte[] truncated = java.util.Arrays.copyOf(jar, jar.length - 22);
        assertThrows(IOException.class, () -> FlinkDependencyDownloader.check(new ByteArrayInputStream(truncated), ignored -> {}));
    }
    @Test void detectsDamagedStoredArchive() {
        assertThrows(IOException.class, () -> FlinkDependencyDownloader.check(new ByteArrayInputStream(new byte[]{1,2,3}), ignored -> {}));
    }
}
