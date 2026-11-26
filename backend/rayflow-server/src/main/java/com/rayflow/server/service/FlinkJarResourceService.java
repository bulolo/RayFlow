package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.mapper.FlinkJarResourceMapper;
import com.rayflow.server.mapper.JobMapper;
import com.rayflow.server.mapper.JobVersionMapper;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.enums.FlinkJarLoadTarget;
import com.rayflow.server.model.enums.ResourceStatus;
import io.minio.BucketExistsArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.InputStream;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.jar.JarEntry;
import java.util.jar.JarInputStream;

@Service
@RequiredArgsConstructor
public class FlinkJarResourceService extends ServiceImpl<FlinkJarResourceMapper, FlinkJarResource> {

    private static final String SCOPE_PLATFORM = "PLATFORM";
    private static final String SCOPE_TENANT = "TENANT";
    private static final long MAX_UPLOAD_BYTES = 256L * 1024 * 1024;
    private static final Pattern JAR_VERSION_PATTERN = Pattern.compile("[-_.](v?\\d+(?:\\.\\d+){1,3}(?:[-_.]?(?:SNAPSHOT|RELEASE|FINAL|RC\\d*|BETA\\d*|ALPHA\\d*))?)$", Pattern.CASE_INSENSITIVE);

    private final TenantAccessService tenantAccessService;
    private final TenantService tenantService;
    private final JobMapper jobMapper;
    private final JobVersionMapper jobVersionMapper;
    private final RayflowArtifactProperties artifactProperties;
    private final ObjectMapper objectMapper;

    public List<FlinkJarResource> listCurrentTenantResources() {
        return buildTenantResourceQuery().list();
    }

    public IPage<FlinkJarResource> pageCurrentTenantResources(Page<FlinkJarResource> page, String keyword,
                                                               String resourceScope, String compatibleFlinkVersion,
                                                               String purpose, String status) {
        var query = buildTenantResourceQuery();
        if (StringUtils.hasText(keyword)) {
            String normalized = keyword.trim();
            query.and(filter -> filter
                    .like(FlinkJarResource::getResourceName, normalized)
                    .or().like(FlinkJarResource::getResourceVersion, normalized)
                    .or().like(FlinkJarResource::getCompatibleFlinkVersion, normalized)
                    .or().like(FlinkJarResource::getStorageUri, normalized)
                    .or().like(FlinkJarResource::getPurpose, normalized)
                    .or().like(FlinkJarResource::getLoadTarget, normalized));
        }
        if (StringUtils.hasText(resourceScope)) query.eq(FlinkJarResource::getResourceScope, resourceScope.trim());
        if (StringUtils.hasText(compatibleFlinkVersion)) {
            String filter = compatibleFlinkVersion.trim();
            if (filter.matches("[0-9]+\\.[0-9]+(?:\\.x)?")) {
                String line = filter.endsWith(".x") ? filter.substring(0, filter.length() - 2) : filter;
                String majorWildcard = line.substring(0, line.indexOf('.')) + ".x";
                query.and(versions -> versions.eq(FlinkJarResource::getCompatibleFlinkVersion, line)
                        .or().likeRight(FlinkJarResource::getCompatibleFlinkVersion, line + ".")
                        .or().eq(FlinkJarResource::getCompatibleFlinkVersion, majorWildcard));
            } else {
                query.eq(FlinkJarResource::getCompatibleFlinkVersion, filter);
            }
        }
        if (StringUtils.hasText(purpose)) query.like(FlinkJarResource::getPurpose, purpose.trim());
        if (StringUtils.hasText(status)) query.eq(FlinkJarResource::getStatus, status.trim());
        return query.page(page);
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<FlinkJarResource> buildTenantResourceQuery() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return lambdaQuery()
                .and(query -> query
                        .eq(FlinkJarResource::getResourceScope, SCOPE_PLATFORM)
                        .or(scope -> scope
                                .eq(FlinkJarResource::getResourceScope, SCOPE_TENANT)
                                .eq(FlinkJarResource::getTenantId, tenantId)))
                .orderByAsc(FlinkJarResource::getResourceScope)
                .orderByDesc(FlinkJarResource::getId);
    }

    public FlinkJarResource getRequired(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkJarResource resource = lambdaQuery()
                .eq(FlinkJarResource::getId, id)
                .and(query -> query
                        .eq(FlinkJarResource::getResourceScope, SCOPE_PLATFORM)
                        .or(scope -> scope
                                .eq(FlinkJarResource::getResourceScope, SCOPE_TENANT)
                                .eq(FlinkJarResource::getTenantId, tenantId)))
                .last("LIMIT 1")
                .one();
        if (resource == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return resource;
    }

    public void createResource(FlinkJarResource resource) {
        normalize(resource);
        rejectManagedDependencyUri(resource.getStorageUri());
        assertMutableName(resource);
        validateUnique(resource, null);
        resource.setResourceScope(SCOPE_TENANT);
        resource.setTenantId(tenantAccessService.requireCurrentTenantId());
        save(resource);
    }

    public void updateResource(Long id, FlinkJarResource resource) {
        FlinkJarResource existing = getRequired(id);
        resource.setId(existing.getId());
        resource.setTenantId(existing.getTenantId());
        resource.setResourceScope(existing.getResourceScope());
        normalize(resource);
        if (!resource.getStorageUri().equals(existing.getStorageUri())) rejectManagedDependencyUri(resource.getStorageUri());
        assertMutable(existing);
        assertMutableName(resource);
        validateUnique(resource, id);
        updateById(resource);
    }

    public void deleteResource(Long id) {
        FlinkJarResource resource = getRequired(id);
        assertMutable(resource);
        assertNotReferenced(resource);
        deleteUploadedObject(resource);
        if (!removeById(id)) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
    }

    public FlinkJarResource uploadResource(MultipartFile file, FlinkJarResource resource) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 文件不能为空");
        }
        String originalFilename = file.getOriginalFilename();
        if (!StringUtils.hasText(originalFilename) || !originalFilename.toLowerCase().endsWith(".jar")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "只支持上传 .jar 文件");
        }
        if (file.getSize() > MAX_UPLOAD_BYTES) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 文件不能超过 256 MB");
        }
        validateJarArchive(file);

        normalizeUploadResource(resource, originalFilename);
        assertMutableName(resource);
        validateUnique(resource, null);
        Tenant tenant = tenantAccessService.requireCurrentTenant();
        String objectKey = buildObjectKey(tenant.getTenantSlug(), resource);
        String checksum = uploadJarObject(file, objectKey);

        resource.setTenantId(tenant.getId());
        resource.setResourceScope(SCOPE_TENANT);
        resource.setStorageUri("s3://" + artifactS3().bucket() + "/" + objectKey);
        resource.setChecksum(checksum);
        try {
            save(resource);
        } catch (RuntimeException e) {
            deleteUploadedObject(resource);
            throw e;
        }
        return resource;
    }

    public FlinkJarResource uploadGeneratedResource(byte[] jarBytes, FlinkJarResource resource) {
        if (jarBytes == null || jarBytes.length == 0 || jarBytes.length > MAX_UPLOAD_BYTES) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生成的 JAR 为空或超过 256 MB");
        }
        String resourceName = StringUtils.hasText(resource.getResourceName()) ? resource.getResourceName().trim() : "flink-udf";
        String resourceVersion = StringUtils.hasText(resource.getResourceVersion()) ? resource.getResourceVersion().trim() : "1.0.0";
        String filename = resourceName + "-" + resourceVersion + ".jar";
        validateJarArchive(jarBytes);
        normalizeUploadResource(resource, filename);
        assertMutableName(resource);
        validateUnique(resource, null);
        Tenant tenant = tenantAccessService.requireCurrentTenant();
        String objectKey = buildObjectKey(tenant.getTenantSlug(), resource);
        String checksum = uploadJarObject(jarBytes, objectKey);
        resource.setTenantId(tenant.getId());
        resource.setResourceScope(SCOPE_TENANT);
        resource.setStorageUri("s3://" + artifactS3().bucket() + "/" + objectKey);
        resource.setChecksum(checksum);
        try {
            save(resource);
        } catch (RuntimeException e) {
            deleteUploadedObject(resource);
            throw e;
        }
        return resource;
    }

    public List<String> resolveActiveStorageUrisForTenant(String dependencyRefs, Long tenantId) {
        return resolveActiveResourcesForTenant(dependencyRefs, tenantId).stream()
                .map(FlinkJarResource::getStorageUri)
                .toList();
    }

    public List<FlinkJarResource> resolveActiveResourcesForTenant(String dependencyRefs, Long tenantId) {
        Set<Long> resourceIds = parseDependencyRefs(dependencyRefs);
        if (resourceIds.isEmpty()) {
            return List.of();
        }
        List<FlinkJarResource> resources = lambdaQuery()
                .and(query -> query
                        .eq(FlinkJarResource::getResourceScope, SCOPE_PLATFORM)
                        .or(scope -> scope
                                .eq(FlinkJarResource::getResourceScope, SCOPE_TENANT)
                                .eq(FlinkJarResource::getTenantId, tenantId)))
                .eq(FlinkJarResource::getStatus, ResourceStatus.ACTIVE.value())
                .in(FlinkJarResource::getId, resourceIds)
                .list();
        if (resources.size() != resourceIds.size()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "依赖 JAR 资源不存在或未启用");
        }
        Map<Long, FlinkJarResource> resourceById = new LinkedHashMap<>();
        for (FlinkJarResource resource : resources) {
            resourceById.put(resource.getId(), resource);
        }
        return resourceIds.stream()
                .map(resourceById::get)
                .toList();
    }

    public FlinkJarResource findActiveByStorageUriForTenant(String storageUri, Long tenantId) {
        FlinkJarResource resource = findRegisteredMainJar(storageUri, tenantId);
        if (resource == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "主 JAR 资源不存在或未启用");
        }
        return resource;
    }

    private FlinkJarResource findVisibleActiveByStorageUri(String storageUri, Long tenantId) {
        FlinkJarResource resource = lambdaQuery()
                .eq(FlinkJarResource::getStorageUri, storageUri)
                .eq(FlinkJarResource::getStatus, ResourceStatus.ACTIVE.value())
                .and(query -> query
                        .eq(FlinkJarResource::getResourceScope, SCOPE_PLATFORM)
                        .or(scope -> scope
                                .eq(FlinkJarResource::getResourceScope, SCOPE_TENANT)
                                .eq(FlinkJarResource::getTenantId, tenantId)))
                .last("LIMIT 1")
                .one();
        if (resource != null && SCOPE_TENANT.equals(resource.getResourceScope())
                && ResourceObjectStorageService.isWorkspaceArtifactUri(storageUri, artifactS3().bucket())
                && !ResourceObjectStorageService.ownsArtifactUri(
                        tenantService.getRequiredById(tenantId), artifactS3().bucket(), storageUri)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "主 JAR 对象不属于当前工作空间");
        }
        return resource;
    }

    private FlinkJarResource findRegisteredMainJar(String storageUri, Long tenantId) {
        FlinkJarResource current = findVisibleActiveByStorageUri(storageUri, tenantId);
        String legacyRoot = "s3://" + artifactS3().bucket() + "/" + BuiltinResourceNames.SYSTEM_JAR_OBJECT_PREFIX;
        if (current != null || storageUri == null || !storageUri.startsWith(legacyRoot)) return current;

        String fileName = storageUri.substring(legacyRoot.length());
        if (!fileName.matches("[A-Za-z0-9._+-]+\\.jar") || isJarUriRegistered(storageUri)) return null;
        return lambdaQuery()
                .eq(FlinkJarResource::getResourceScope, SCOPE_PLATFORM)
                .eq(FlinkJarResource::getStatus, ResourceStatus.ACTIVE.value())
                .apply("concat(resource_name, '-', resource_version, '.jar') = {0}", fileName)
                .orderByAsc(FlinkJarResource::getId)
                .last("LIMIT 1")
                .one();
    }

    private boolean isJarUriRegistered(String storageUri) {
        return lambdaQuery().eq(FlinkJarResource::getStorageUri, storageUri).exists();
    }

    public String resolveRestMainJarUri(String storageUri, Long tenantId) {
        FlinkJarResource resource = findRegisteredMainJar(storageUri, tenantId);
        if (resource != null) {
            return resource.getStorageUri();
        }
        if (!isJarUriRegistered(storageUri) && ResourceObjectStorageService.ownsArtifactUri(
                tenantService.getRequiredById(tenantId), artifactS3().bucket(), storageUri)) {
            return storageUri;
        }
        throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                "主 JAR 资源不存在、未启用或不属于当前工作空间，请在资源中心登记后重试");
    }

    public void validateFlinkCompatibility(List<FlinkJarResource> resources, String runtimeVersion) {
        for (FlinkJarResource resource : resources) {
            if (!isCompatibleFlinkVersion(resource.getCompatibleFlinkVersion(), runtimeVersion)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "JAR 资源与 Flink " + runtimeVersion + " 不兼容: "
                                + resource.getResourceName() + ":" + resource.getResourceVersion()
                                + " (兼容范围 " + resource.getCompatibleFlinkVersion() + ")");
            }
        }
    }

    static boolean isCompatibleFlinkVersion(String compatible, String runtimeVersion) {
        if (!StringUtils.hasText(compatible) || !StringUtils.hasText(runtimeVersion)) {
            return false;
        }
        String expected = compatible.trim();
        String runtime = runtimeVersion.trim();
        if (expected.endsWith(".x")) {
            return runtime.startsWith(expected.substring(0, expected.length() - 1));
        }
        return runtime.equals(expected) || runtime.startsWith(expected + ".");
    }

    private static Set<Long> parseDependencyRefs(String dependencyRefs) {
        Set<Long> resourceIds = new LinkedHashSet<>();
        if (!StringUtils.hasText(dependencyRefs)) {
            return resourceIds;
        }
        for (String part : dependencyRefs.split(",")) {
            String trimmed = part.trim();
            if (!StringUtils.hasText(trimmed)) {
                continue;
            }
            try {
                resourceIds.add(Long.parseLong(trimmed));
            } catch (NumberFormatException e) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "依赖资源引用必须是 JAR 资源 ID，多个用逗号分隔");
            }
        }
        return resourceIds;
    }

    private String uploadJarObject(MultipartFile file, String objectKey) {
        try {
            RayflowArtifactProperties.S3 s3 = artifactS3();
            MinioClient client = MinioClient.builder()
                    .endpoint(s3.endpoint())
                    .credentials(s3.accessKey(), s3.secretKey())
                    .region(s3.region())
                    .build();
            boolean bucketExists = client.bucketExists(BucketExistsArgs.builder().bucket(s3.bucket()).build());
            if (!bucketExists) {
                client.makeBucket(MakeBucketArgs.builder().bucket(s3.bucket()).build());
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream inputStream = file.getInputStream();
                 DigestInputStream digestInputStream = new DigestInputStream(inputStream, digest)) {
                client.putObject(PutObjectArgs.builder()
                        .bucket(s3.bucket())
                        .object(objectKey)
                        .stream(digestInputStream, file.getSize(), -1)
                        .contentType("application/java-archive")
                        .build());
            }
            return "sha256:" + HexFormat.of().formatHex(digest.digest());
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "上传 JAR 到 S3 失败: " + e.getMessage());
        }
    }

    private String uploadJarObject(byte[] bytes, String objectKey) {
        try {
            RayflowArtifactProperties.S3 s3 = artifactS3();
            MinioClient client = MinioClient.builder()
                    .endpoint(s3.endpoint())
                    .credentials(s3.accessKey(), s3.secretKey())
                    .region(s3.region())
                    .build();
            boolean bucketExists = client.bucketExists(BucketExistsArgs.builder().bucket(s3.bucket()).build());
            if (!bucketExists) client.makeBucket(MakeBucketArgs.builder().bucket(s3.bucket()).build());
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (DigestInputStream input = new DigestInputStream(new ByteArrayInputStream(bytes), digest)) {
                client.putObject(PutObjectArgs.builder().bucket(s3.bucket()).object(objectKey)
                        .stream(input, bytes.length, -1).contentType("application/java-archive").build());
            }
            return "sha256:" + HexFormat.of().formatHex(digest.digest());
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "上传生成的 UDF JAR 到 S3 失败: " + e.getMessage());
        }
    }

    static void validateJarArchive(MultipartFile file) {
        try (JarInputStream input = new JarInputStream(file.getInputStream())) {
            boolean hasEntry = false;
            long expandedBytes = 0;
            byte[] buffer = new byte[8192];
            JarEntry entry;
            while ((entry = input.getNextJarEntry()) != null) {
                if (!entry.isDirectory()) {
                    hasEntry = true;
                    int read;
                    while ((read = input.read(buffer)) != -1) {
                        expandedBytes += read;
                        if (expandedBytes > 1024L * 1024 * 1024) {
                            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 解压后内容过大");
                        }
                    }
                }
            }
            if (!hasEntry) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 文件不是有效的 Java Archive");
            }
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 文件损坏或格式不合法");
        }
    }

    static void validateJarArchive(byte[] bytes) {
        try (JarInputStream input = new JarInputStream(new ByteArrayInputStream(bytes))) {
            if (input.getNextJarEntry() == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生成的 JAR 不是有效的 Java Archive");
            }
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "生成的 JAR 损坏或格式不合法");
        }
    }

    private void deleteUploadedObject(FlinkJarResource resource) {
        try {
            URI uri = URI.create(resource.getStorageUri());
            String objectKey = uri.getPath() == null ? "" : uri.getPath().replaceFirst("^/", "");
            if (!artifactS3().bucket().equals(uri.getHost()) || !objectKey.startsWith("flink-jars/")) {
                return;
            }
            long sharedReferences = lambdaQuery()
                    .eq(FlinkJarResource::getStorageUri, resource.getStorageUri())
                    .ne(resource.getId() != null, FlinkJarResource::getId, resource.getId())
                    .count();
            if (sharedReferences > 0) {
                return;
            }
            MinioClient.builder()
                    .endpoint(artifactS3().endpoint())
                    .credentials(artifactS3().accessKey(), artifactS3().secretKey())
                    .region(artifactS3().region())
                    .build()
                    .removeObject(RemoveObjectArgs.builder()
                            .bucket(artifactS3().bucket())
                            .object(objectKey)
                            .build());
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "删除 JAR 对象失败: " + e.getMessage());
        }
    }

    private static String buildObjectKey(String tenantSlug, FlinkJarResource resource) {
        String resourceName = sanitizePathPart(resource.getResourceName());
        String resourceVersion = sanitizePathPart(resource.getResourceVersion());
        return "flink-jars/"
                + sanitizePathPart(tenantSlug) + "/"
                + resourceName + "-" + resourceVersion + ".jar";
    }

    private static String sanitizePathPart(String value) {
        if (!StringUtils.hasText(value)) {
            return "unknown";
        }
        return value.trim().replaceAll("[^A-Za-z0-9._-]", "-");
    }

    private static void normalizeUploadResource(FlinkJarResource resource, String originalFilename) {
        String filenameWithoutExtension = originalFilename.trim().substring(0, originalFilename.trim().length() - 4);
        if (!StringUtils.hasText(resource.getResourceName())) {
            resource.setResourceName(stripJarVersion(filenameWithoutExtension));
        }
        if (!StringUtils.hasText(resource.getResourceName())) {
            resource.setResourceName(filenameWithoutExtension);
        }
        resource.setResourceName(resource.getResourceName().trim());
        if (resource.getResourceVersion() == null || resource.getResourceVersion().isBlank()) {
            resource.setResourceVersion(inferJarVersion(filenameWithoutExtension));
        }
        resource.setResourceVersion(resource.getResourceVersion().trim());
        if (resource.getCompatibleFlinkVersion() == null || resource.getCompatibleFlinkVersion().isBlank()) {
            resource.setCompatibleFlinkVersion("2.x");
        }
        resource.setCompatibleFlinkVersion(resource.getCompatibleFlinkVersion().trim());
        if (resource.getStatus() == null || resource.getStatus().isBlank()) {
            resource.setStatus(ResourceStatus.ACTIVE.value());
        }
        resource.setStatus(resource.getStatus().trim());
        if (!ResourceStatus.isActiveInactive(resource.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "资源状态不合法");
        }
        normalizePurpose(resource);
        normalizeLoadTarget(resource);
    }

    private static String stripJarVersion(String filename) {
        return JAR_VERSION_PATTERN.matcher(filename).replaceFirst("");
    }

    private static String inferJarVersion(String filename) {
        Matcher matcher = JAR_VERSION_PATTERN.matcher(filename);
        if (!matcher.find()) {
            return "1.0.0";
        }
        String version = matcher.group(1);
        return version.toLowerCase().startsWith("v") ? version.substring(1) : version;
    }

    private void validateUnique(FlinkJarResource resource, Long currentId) {
        String resourceScope = StringUtils.hasText(resource.getResourceScope()) ? resource.getResourceScope() : SCOPE_TENANT;
        Long duplicateCount = lambdaQuery()
                .eq(FlinkJarResource::getResourceScope, resourceScope)
                .eq(SCOPE_TENANT.equals(resourceScope), FlinkJarResource::getTenantId, tenantAccessService.requireCurrentTenantId())
                .isNull(SCOPE_PLATFORM.equals(resourceScope), FlinkJarResource::getTenantId)
                .eq(FlinkJarResource::getResourceName, resource.getResourceName())
                .eq(FlinkJarResource::getResourceVersion, resource.getResourceVersion())
                .ne(currentId != null, FlinkJarResource::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink JAR 资源名称和版本已存在");
        }
    }

    private static void rejectManagedDependencyUri(String uri) {
        if (URI.create(uri).getPath().startsWith("/flink-dependencies/")) {
            throw new BusinessException(400, "托管依赖请通过依赖管理登记，不能直接填写其存储地址");
        }
    }

    private static void assertMutable(FlinkJarResource resource) {
        if (SCOPE_PLATFORM.equals(resource.getResourceScope())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "平台级 Flink JAR 由平台维护，不能修改或删除");
        }
    }

    private static void assertMutableName(FlinkJarResource resource) {
        if (isBuiltinJarNameVersion(resource)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "系统内置 JAR 由平台维护，不能手动创建");
        }
    }

    private static boolean isBuiltinJarNameVersion(FlinkJarResource resource) {
        return isJarNameVersion(resource, BuiltinResourceNames.PAIMON_ACTION_JAR_RESOURCE, BuiltinResourceNames.PAIMON_ACTION_JAR_VERSION)
                || isJarNameVersion(resource, BuiltinResourceNames.FLINK_WORD_COUNT_JAR_RESOURCE, BuiltinResourceNames.FLINK_WORD_COUNT_JAR_VERSION);
    }

    private static boolean isJarNameVersion(FlinkJarResource resource, String resourceName, String resourceVersion) {
        return resourceName.equals(resource.getResourceName())
                && resourceVersion.equals(resource.getResourceVersion());
    }

    private void normalize(FlinkJarResource resource) {
        if (!StringUtils.hasText(resource.getResourceName())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "资源名称不能为空");
        }
        resource.setResourceName(resource.getResourceName().trim());
        if (!StringUtils.hasText(resource.getResourceScope())) {
            resource.setResourceScope(SCOPE_TENANT);
        }
        resource.setResourceScope(resource.getResourceScope().trim().toUpperCase());
        if (!SCOPE_PLATFORM.equals(resource.getResourceScope()) && !SCOPE_TENANT.equals(resource.getResourceScope())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "资源作用域不合法");
        }
        if (!StringUtils.hasText(resource.getStorageUri()) || !resource.getStorageUri().trim().startsWith("s3://")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 资源地址必须使用 s3://");
        }
        resource.setStorageUri(resource.getStorageUri().trim());
        String artifactBucket = artifactS3().bucket();
        if (!resource.getStorageUri().startsWith("s3://" + artifactBucket + "/")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 资源必须存储在平台 Artifact Bucket: " + artifactBucket);
        }
        if (resource.getResourceVersion() == null || resource.getResourceVersion().isBlank()) {
            resource.setResourceVersion("1.0.0");
        }
        resource.setResourceVersion(resource.getResourceVersion().trim());
        if (resource.getCompatibleFlinkVersion() == null || resource.getCompatibleFlinkVersion().isBlank()) {
            resource.setCompatibleFlinkVersion("2.x");
        }
        resource.setCompatibleFlinkVersion(resource.getCompatibleFlinkVersion().trim());
        if (resource.getStatus() == null || resource.getStatus().isBlank()) {
            resource.setStatus(ResourceStatus.ACTIVE.value());
        }
        resource.setStatus(resource.getStatus().trim());
        if (!ResourceStatus.isActiveInactive(resource.getStatus())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "资源状态不合法");
        }
        normalizePurpose(resource);
        normalizeLoadTarget(resource);
    }

    private static void normalizePurpose(FlinkJarResource resource) {
        if (!StringUtils.hasText(resource.getPurpose())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 用途不能为空");
        }
        String purpose = resource.getPurpose().trim();
        if (purpose.length() > 256) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 用途不能超过 256 字符");
        }
        resource.setPurpose(purpose);
    }

    private static void normalizeLoadTarget(FlinkJarResource resource) {
        try {
            FlinkJarLoadTarget target = FlinkJarLoadTarget.from(resource.getLoadTarget());
            resource.setLoadTarget(target.name());
            if (target != FlinkJarLoadTarget.PLUGIN) {
                resource.setPluginDirectory(null);
                return;
            }
            if (!StringUtils.hasText(resource.getPluginDirectory())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "插件类型 JAR 必须配置插件目录");
            }
            String directory = resource.getPluginDirectory().trim();
            if (!directory.matches("[A-Za-z0-9._-]+")) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "插件目录只能包含字母、数字、点、下划线和连字符");
            }
            resource.setPluginDirectory(directory);
        } catch (IllegalArgumentException exception) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "部署类型不合法");
        }
    }

    private void assertNotReferenced(FlinkJarResource resource) {
        List<Job> jobs = jobMapper.selectList(com.baomidou.mybatisplus.core.toolkit.Wrappers
                .lambdaQuery(Job.class)
                .select(Job::getId, Job::getJobName, Job::getDependencyRefs, Job::getJarUri)
                .eq(SCOPE_TENANT.equals(resource.getResourceScope()), Job::getTenantId, resource.getTenantId()));
        for (Job job : jobs) {
            if (referencesResourceId(job.getDependencyRefs(), resource.getId())
                    || resource.getStorageUri().equals(job.getJarUri())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "JAR 资源已被作业引用，不能删除: " + job.getJobName());
            }
        }
        List<JobVersion> versions = jobVersionMapper.selectList(com.baomidou.mybatisplus.core.toolkit.Wrappers
                .lambdaQuery(JobVersion.class)
                .select(JobVersion::getJobId, JobVersion::getVersionName, JobVersion::getSnapshotJson)
                .eq(JobVersion::getTenantId, resource.getTenantId()));
        for (JobVersion version : versions) {
            if (snapshotReferencesResource(version.getSnapshotJson(), resource, objectMapper)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "JAR 资源已被发布版本引用，不能删除: 作业 ID " + version.getJobId()
                                + " / " + version.getVersionName());
            }
        }
    }

    static boolean snapshotReferencesResource(String snapshotJson, FlinkJarResource resource, ObjectMapper objectMapper) {
        if (!StringUtils.hasText(snapshotJson)) {
            return false;
        }
        try {
            JsonNode snapshot = objectMapper.readTree(snapshotJson);
            return resource.getStorageUri().equals(snapshot.path("jarUri").asText())
                    || referencesResourceId(snapshot.path("dependencyRefs").asText(), resource.getId());
        } catch (BusinessException exception) {
            throw exception;
        } catch (Exception exception) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "作业版本快照解析失败，无法安全删除 JAR 资源");
        }
    }

    private static boolean referencesResourceId(String dependencyRefs, Long resourceId) {
        if (!StringUtils.hasText(dependencyRefs) || resourceId == null) return false;
        String expectedId = resourceId.toString();
        for (String part : dependencyRefs.split(",")) {
            if (expectedId.equals(part.trim())) return true;
        }
        return false;
    }

    private RayflowArtifactProperties.S3 artifactS3() {
        return artifactProperties.s3();
    }
}
