package com.rayflow.server.service.dependency;

import org.springframework.stereotype.Component;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.function.LongConsumer;
import java.util.zip.ZipInputStream;

@Component
public class FlinkDependencyDownloader {
    static final long MAX_BYTES = 512L * 1024 * 1024;
    private final URI repository;

    public FlinkDependencyDownloader() { this(URI.create("https://repo.maven.apache.org/maven2/")); }
    FlinkDependencyDownloader(URI repository) { this.repository = repository; }

    public record Download(Path path, String checksum, long size) implements AutoCloseable {
        @Override public void close() throws IOException { Files.deleteIfExists(path); }
    }

    public Download download(FlinkDependencyCatalog.Artifact artifact, LongConsumer progress) throws Exception {
        URI uri = repository.resolve(artifact.mavenPath());
        String algorithm = null;
        String expected = null;
        for (String candidate : new String[]{"SHA-512", "SHA-256", "SHA-1"}) {
            String suffix = candidate.toLowerCase().replace("-", "");
            HttpURLConnection connection = open(URI.create(uri + "." + suffix));
            try {
                int status = connection.getResponseCode();
                if (status == 404) continue;
                if (status != 200) throw new IOException("获取官方校验值失败，HTTP " + status);
                try (InputStream input = connection.getInputStream()) {
                    String value = new String(input.readNBytes(4097), StandardCharsets.US_ASCII).trim();
                    int length = candidate.equals("SHA-512") ? 128 : candidate.equals("SHA-256") ? 64 : 40;
                    String token = value.split("\\s+")[0];
                    if (value.length() > 4096 || !token.matches("[a-fA-F0-9]{" + length + "}")) {
                        throw new IOException("官方校验值格式不合法");
                    }
                    algorithm = candidate;
                    expected = token;
                    break;
                }
            } finally { connection.disconnect(); }
        }
        if (expected == null) throw new IOException("未找到官方校验值，已停止下载");
        Path file = Files.createTempFile("rayflow-dependency-", ".jar");
        boolean success = false;
        HttpURLConnection connection = open(uri);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("下载失败，HTTP " + connection.getResponseCode());
            if (connection.getContentLengthLong() > MAX_BYTES) throw new IOException("依赖包超过 512 MB");
            MessageDigest published = MessageDigest.getInstance(algorithm);
            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            long size;
            try (InputStream input = connection.getInputStream(); OutputStream output = Files.newOutputStream(file)) {
                size = copyBounded(input, output, progress, published, sha256);
            }
            if (!HexFormat.of().formatHex(published.digest()).equalsIgnoreCase(expected)) throw new IOException("官方校验值不匹配");
            validateJar(file, progress);
            success = true;
            return new Download(file, "sha256:" + HexFormat.of().formatHex(sha256.digest()), size);
        } finally {
            connection.disconnect();
            if (!success) Files.deleteIfExists(file);
        }
    }

    private HttpURLConnection open(URI uri) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) uri.toURL().openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(30_000);
        connection.setRequestProperty("User-Agent", "RayFlow-Dependency-Manager/1.3.7");
        return connection;
    }

    static long copyBounded(InputStream input, OutputStream output, LongConsumer progress, MessageDigest... digests) throws IOException {
        byte[] buffer = new byte[65536];
        long count = 0;
        long deadline = System.nanoTime() + java.time.Duration.ofMinutes(5).toNanos();
        int n;
        while ((n = input.read(buffer)) != -1) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException("任务已中断");
            if (System.nanoTime() > deadline) throw new IOException("下载超时，请重试");
            count += n;
            if (count > MAX_BYTES) throw new IOException("依赖包超过 512 MB");
            for (MessageDigest digest : digests) digest.update(buffer, 0, n);
            output.write(buffer, 0, n);
            progress.accept(count);
        }
        return count;
    }

    public static String check(InputStream input, LongConsumer progress) throws Exception {
        Path file = Files.createTempFile("rayflow-dependency-check-", ".jar");
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            try (OutputStream output = Files.newOutputStream(file)) { copyBounded(input, output, progress, sha); }
            validateJar(file, progress);
            return "sha256:" + HexFormat.of().formatHex(sha.digest());
        } finally { Files.deleteIfExists(file); }
    }

    static void validateJar(Path file, LongConsumer heartbeat) throws IOException {
        try (java.util.zip.ZipFile zip = new java.util.zip.ZipFile(file.toFile())) {
            if (zip.size() == 0) throw new IOException("JAR 不能为空");
        } catch (java.util.zip.ZipException e) {
            throw new IOException("JAR 文件损坏或格式不合法", e);
        }
        long expanded = 0;
        boolean hasEntry = false;
        try (ZipInputStream input = new ZipInputStream(Files.newInputStream(file))) {
            byte[] buffer = new byte[65536];
            java.util.zip.ZipEntry entry;
            while ((entry = input.getNextEntry()) != null) {
                if (entry.isDirectory()) continue;
                hasEntry = true;
                int n;
                while ((n = input.read(buffer)) != -1) {
                    if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException("任务已中断");
                    expanded += n;
                    if (expanded > 1024L * 1024 * 1024) throw new IOException("JAR 解压后超过 1 GB");
                    heartbeat.accept(-1);
                }
            }
        }
        if (!hasEntry) throw new IOException("文件不是有效的 JAR");
    }
}
