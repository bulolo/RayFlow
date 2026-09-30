package com.rayflow.server.service.dependency;

import com.rayflow.server.config.properties.RayflowArtifactProperties;
import io.minio.CopyObjectArgs;
import io.minio.CopySource;
import io.minio.GetObjectArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import io.minio.StatObjectArgs;
import io.minio.errors.ErrorResponseException;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.UUID;

@Component
public class FlinkDependencyStorage {
    private static final String PLATFORM_PREFIX = "flink-dependencies/platform/";
    private static final int MAX_MANIFEST_BYTES = 64 * 1024;

    private final MinioClient client;
    private final String bucket;

    public FlinkDependencyStorage(RayflowArtifactProperties properties) {
        var s3 = properties.s3();
        this.bucket = s3.bucket();
        this.client = MinioClient.builder().endpoint(s3.endpoint()).credentials(s3.accessKey(), s3.secretKey())
                .region(s3.region()).build();
    }

    public String putPlatform(String profile, FlinkDependencyCatalog.Artifact artifact,
                              FlinkDependencyDownloader.Download download) throws Exception {
        String key = PLATFORM_PREFIX + profile + "/" + artifact.id() + "/"
                + artifact.version() + "/" + download.checksum().substring(7) + ".jar";
        try (InputStream input = Files.newInputStream(download.path())) {
            client.putObject(PutObjectArgs.builder().bucket(bucket).object(key)
                    .stream(input, download.size(), -1).contentType("application/java-archive").build());
        }
        return resourceUri(key);
    }

    public boolean platformExists(String uri) throws Exception {
        try {
            client.statObject(StatObjectArgs.builder().bucket(bucket).object(platformKey(uri)).build());
            return true;
        } catch (ErrorResponseException e) {
            if (isMissingObject(e)) return false;
            throw e;
        }
    }

    public InputStream readPlatform(String uri) throws Exception {
        return client.getObject(GetObjectArgs.builder().bucket(bucket).object(platformKey(uri)).build());
    }

    public void deletePlatform(String uri) throws Exception {
        client.removeObject(RemoveObjectArgs.builder().bucket(bucket).object(platformKey(uri)).build());
    }

    // Read-only access: callers must first resolve an authorized JAR resource from the database.
    public long resourceSize(String uri) throws Exception {
        try {
            return client.statObject(StatObjectArgs.builder().bucket(bucket).object(resourceKey(uri)).build()).size();
        } catch (ErrorResponseException e) {
            if (isMissingObject(e)) return -1;
            throw e;
        }
    }

    public InputStream readResource(String uri) throws Exception {
        return client.getObject(GetObjectArgs.builder().bucket(bucket).object(resourceKey(uri)).build());
    }

    String resourceKey(String uri) {
        String prefix = "s3://" + bucket + "/";
        if (uri == null || !uri.startsWith(prefix) || uri.contains("..") || uri.contains("\\"))
            throw new IllegalArgumentException("资源不在平台制品存储中");
        return uri.substring(prefix.length());
    }

    public String stageRuntime(String profile, String filename, String checksum, String sourceUri) throws Exception {
        return stageSnapshot("flink-runtime", profile, filename, checksum, sourceUri);
    }

    public String stageComponent(String profile, String filename, String checksum, String sourceUri) throws Exception {
        return stageSnapshot("flink-components", profile, filename, checksum, sourceUri);
    }

    private String stageSnapshot(String prefix, String profile, String filename, String checksum, String sourceUri) throws Exception {
        if (!profile.matches("flink-[0-9]+\\.[0-9]+\\.x") || !filename.matches("[a-zA-Z0-9._+-]+\\.jar")
                || !checksum.matches("sha256:[a-f0-9]{64}")) throw new IllegalArgumentException("运行时依赖清单不合法");
        String target = prefix + "/" + profile + "/" + checksum.substring(7) + "/" + filename;
        String temporary = "flink-runtime-staging/" + UUID.randomUUID() + ".jar";
        try {
            client.copyObject(CopyObjectArgs.builder().bucket(bucket).object(temporary)
                    .source(CopySource.builder().bucket(bucket).object(resourceKey(sourceUri)).build()).build());
            // Verify a private snapshot before writing a content-addressed object. A changed
            // source must never overwrite an already published object with invalid bytes.
            try (InputStream input = readResource(resourceUri(temporary))) {
                if (!checksum.equals(FlinkDependencyDownloader.check(input, ignored -> { })))
                    throw new IllegalStateException("发布副本校验失败，未更新运行时清单");
            }
            client.copyObject(CopyObjectArgs.builder().bucket(bucket).object(target)
                    .source(CopySource.builder().bucket(bucket).object(temporary).build()).build());
        } finally {
            client.removeObject(RemoveObjectArgs.builder().bucket(bucket).object(temporary).build());
        }
        return target;
    }

    public String resourceUri(String key) {
        return "s3://" + bucket + "/" + key;
    }

    public void publishRuntime(String profile, String manifest) throws Exception {
        byte[] bytes = manifest.getBytes(StandardCharsets.UTF_8);
        try (InputStream input = new ByteArrayInputStream(bytes)) {
            client.putObject(PutObjectArgs.builder().bucket(bucket).object("flink-runtime/" + profile + "/manifest.tsv")
                    .stream(input, bytes.length, -1).contentType("text/tab-separated-values").build());
        }
    }

    public String readRuntimeManifest(String profile) throws Exception {
        String key = "flink-runtime/" + profile + "/manifest.tsv";
        // One-time compatibility bridge for previously published 1.3.7/1.3.8 patch profiles.
        if (resourceSize(resourceUri(key)) < 0) {
            if (!"flink-2.2.x".equals(profile)) return null;
            key = "flink-runtime/flink-2.2.1/manifest.tsv";
            if (resourceSize(resourceUri(key)) < 0) return null;
        }
        try (InputStream input = readResource(resourceUri(key))) {
            byte[] bytes = input.readNBytes(MAX_MANIFEST_BYTES + 1);
            if (bytes.length > MAX_MANIFEST_BYTES) throw new IllegalStateException("已发布清单过大");
            return new String(bytes, StandardCharsets.UTF_8);
        }
    }

    public String runtimeStatus(String profile) {
        try {
            return readRuntimeManifest(profile) != null ? "PUBLISHED" : "UNPUBLISHED";
        } catch (Exception e) {
            return "UNAVAILABLE";
        }
    }

    private static boolean isMissingObject(ErrorResponseException exception) {
        String code = exception.errorResponse().code();
        return "NoSuchKey".equals(code) || "NoSuchObject".equals(code);
    }

    private String platformKey(String uri) {
        String key = resourceKey(uri);
        if (!key.startsWith(PLATFORM_PREFIX)) throw new IllegalArgumentException("不是平台托管依赖");
        return key;
    }
}
