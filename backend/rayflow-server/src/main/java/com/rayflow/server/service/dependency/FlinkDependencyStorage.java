package com.rayflow.server.service.dependency;

import com.rayflow.server.config.properties.RayflowArtifactProperties;
import io.minio.*;
import io.minio.errors.ErrorResponseException;
import org.springframework.stereotype.Component;

import java.io.InputStream;
import java.nio.file.Files;

@Component
public class FlinkDependencyStorage {
    private final MinioClient client;
    private final String bucket;

    public FlinkDependencyStorage(RayflowArtifactProperties properties) {
        var s3 = properties.s3();
        this.bucket = s3.bucket();
        this.client = MinioClient.builder().endpoint(s3.endpoint()).credentials(s3.accessKey(), s3.secretKey())
                .region(s3.region()).build();
    }

    public String put(long tenant, String profile, FlinkDependencyCatalog.Artifact artifact,
                      FlinkDependencyDownloader.Download download) throws Exception {
        String key = "flink-dependencies/" + tenant + "/" + profile + "/" + artifact.id() + "/"
                + artifact.version() + "/" + download.checksum().substring(7) + ".jar";
        // Bucket provisioning remains the existing platform bootstrap's responsibility.
        try (InputStream input = Files.newInputStream(download.path())) {
            client.putObject(PutObjectArgs.builder().bucket(bucket).object(key)
                    .stream(input, download.size(), -1).contentType("application/java-archive").build());
        }
        return "s3://" + bucket + "/" + key;
    }

    public boolean exists(long tenant, String uri) throws Exception {
        try {
            client.statObject(StatObjectArgs.builder().bucket(bucket).object(key(tenant, uri)).build());
            return true;
        } catch (ErrorResponseException e) {
            if ("NoSuchKey".equals(e.errorResponse().code()) || "NoSuchObject".equals(e.errorResponse().code())) return false;
            throw e;
        }
    }

    public InputStream read(long tenant, String uri) throws Exception {
        return client.getObject(GetObjectArgs.builder().bucket(bucket).object(key(tenant, uri)).build());
    }

    public void delete(long tenant, String uri) throws Exception {
        client.removeObject(RemoveObjectArgs.builder().bucket(bucket).object(key(tenant, uri)).build());
    }

    // Read-only access: callers must first resolve an authorized JAR resource from the database.
    public long resourceSize(String uri) throws Exception {
        try {
            return client.statObject(StatObjectArgs.builder().bucket(bucket).object(resourceKey(uri)).build()).size();
        } catch (ErrorResponseException e) {
            if ("NoSuchKey".equals(e.errorResponse().code()) || "NoSuchObject".equals(e.errorResponse().code())) return -1;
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

    String key(long tenant, String uri) {
        String prefix = "s3://" + bucket + "/flink-dependencies/" + tenant + "/";
        if (!uri.startsWith(prefix) || uri.contains("..") || uri.contains("\\")) {
            throw new IllegalArgumentException("不是当前工作空间的托管依赖");
        }
        return uri.substring(("s3://" + bucket + "/").length());
    }
}
