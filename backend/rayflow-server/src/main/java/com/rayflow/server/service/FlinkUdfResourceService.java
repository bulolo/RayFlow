package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlinkUdfResourceMapper;
import com.rayflow.server.mapper.FlinkUdfDraftMapper;
import com.rayflow.server.model.entity.FlinkUdfDraft;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.FlinkUdfResource;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.enums.FlinkJarLoadTarget;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.request.resource.FlinkUdfBuildRequest;
import com.rayflow.server.model.request.resource.FlinkUdfDraftRequest;
import com.rayflow.server.model.response.resource.FlinkUdfResourceResponse;
import com.rayflow.server.model.response.resource.FlinkUdfDraftResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class FlinkUdfResourceService extends ServiceImpl<FlinkUdfResourceMapper, FlinkUdfResource> {

    private static final int MAX_SOURCE_CHARS = 256_000;
    private static final Pattern CLASS_NAME = Pattern.compile("[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)+");

    private final TenantAccessService tenantAccessService;
    private final FlinkUdfDraftMapper draftMapper;
    private final FlinkClusterService flinkClusterService;
    private final FlinkJarResourceService jarResourceService;
    private final ImageBuildWorkerClient workerClient;

    public List<FlinkUdfResourceResponse> listCurrentTenantResources() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        return lambdaQuery().eq(FlinkUdfResource::getTenantId, tenantId)
                .orderByDesc(FlinkUdfResource::getCreatedAt)
                .list().stream().map(this::toResponse).toList();
    }

    public FlinkUdfResourceResponse get(Long id) {
        return toResponse(getRequired(id));
    }

    public List<FlinkUdfDraftResponse> listDrafts() {
        return draftMapper.selectList(Wrappers.<FlinkUdfDraft>lambdaQuery()
                .eq(FlinkUdfDraft::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(FlinkUdfDraft::getUpdatedAt)).stream().map(FlinkUdfDraftResponse::from).toList();
    }

    @Transactional
    public FlinkUdfDraftResponse saveDraft(FlinkUdfDraftRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        String name = request.getUdfName().trim();
        FlinkUdfDraft draft = request.getId() == null ? null : draftMapper.selectOne(Wrappers.<FlinkUdfDraft>lambdaQuery()
                .eq(FlinkUdfDraft::getId, request.getId())
                .eq(FlinkUdfDraft::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (request.getId() != null && draft == null) throw new BusinessException(ResultCode.NOT_FOUND);
        FlinkUdfDraft nameConflict = draftMapper.selectOne(Wrappers.<FlinkUdfDraft>lambdaQuery()
                .eq(FlinkUdfDraft::getTenantId, tenantId)
                .apply("LOWER(udf_name) = {0}", name.toLowerCase(Locale.ROOT))
                .ne(draft != null, FlinkUdfDraft::getId, draft == null ? -1L : draft.getId())
                .last("LIMIT 1"));
        if (nameConflict != null) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该函数名已有草稿，请打开现有草稿继续编辑");
        if (draft == null) draft = new FlinkUdfDraft();
        if (draft.getId() == null) {
            draft.setTenantId(tenantId);
        }
        draft.setUdfName(name);
        draft.setClassName(request.getClassName().trim());
        draft.setSourceCode(request.getSourceCode());
        if (draft.getId() == null) draftMapper.insert(draft);
        else draftMapper.updateById(draft);
        return FlinkUdfDraftResponse.from(draft);
    }

    @Transactional
    public void deleteDraft(Long id) {
        FlinkUdfDraft draft = draftMapper.selectOne(Wrappers.<FlinkUdfDraft>lambdaQuery()
                .eq(FlinkUdfDraft::getId, id)
                .eq(FlinkUdfDraft::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1"));
        if (draft == null) throw new BusinessException(ResultCode.NOT_FOUND);
        draftMapper.deleteById(id);
    }

    public FlinkUdfResourceResponse build(FlinkUdfBuildRequest request) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        String name = request.getUdfName().trim();
        String version = request.getUdfVersion().trim();
        String className = request.getClassName().trim();
        String source = request.getSourceCode();
        FlinkCluster cluster = flinkClusterService.getRequired(request.getClusterId());
        String flinkVersion = cluster.getFlinkVersion();
        if (flinkVersion == null || !flinkVersion.matches("2\\.[0-9]+\\.[0-9]+")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "所选 Flink 运行时版本无法识别，请先检查运行时连接并确认版本");
        }
        String compatibleFlinkVersion = flinkVersion.replaceFirst("^(2\\.[0-9]+)\\.[0-9]+$", "$1.x");
        if (source == null || source.isBlank() || source.length() > MAX_SOURCE_CHARS
                || source.getBytes(StandardCharsets.UTF_8).length > MAX_SOURCE_CHARS) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "UDF 源码不能为空且不能超过 256 KB");
        }
        if (!CLASS_NAME.matcher(className).matches()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Java 类名必须是完整包名，例如 com.example.MyFunction");
        }
        boolean exists = lambdaQuery().eq(FlinkUdfResource::getTenantId, tenantId)
                .apply("LOWER(udf_name) = {0}", name.toLowerCase(Locale.ROOT))
                .eq(FlinkUdfResource::getUdfVersion, version).exists();
        if (exists) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "该 UDF 名称和版本已存在，请使用新版本号");

        byte[] jarBytes = workerClient.buildJavaUdf(className, source, flinkVersion);
        FlinkJarResource jar = new FlinkJarResource();
        jar.setResourceName("udf-" + name);
        jar.setResourceVersion(version);
        jar.setCompatibleFlinkVersion(compatibleFlinkVersion);
        jar.setStatus(ResourceStatus.ACTIVE.value());
        jar.setPurpose("Flink Java Scalar UDF: " + name);
        jar.setLoadTarget(FlinkJarLoadTarget.USER_LIB.name());
        jar.setPluginDirectory(null);
        jar = jarResourceService.uploadGeneratedResource(jarBytes, jar);

        FlinkUdfResource resource = new FlinkUdfResource();
        resource.setUdfName(name);
        resource.setUdfVersion(version);
        resource.setClassName(className);
        resource.setFunctionKind("SCALAR");
        resource.setSourceCode(source);
        resource.setCompatibleFlinkVersion(compatibleFlinkVersion);
        resource.setBuildLog("编译成功；Flink Table API " + flinkVersion + "；JAR SHA-256: " + jar.getChecksum());
        resource.setJarResourceId(jar.getId());
        resource.setTenantId(tenantId);
        resource.setSystemBuiltIn(false);
        try {
            save(resource);
        } catch (RuntimeException e) {
            try {
                jarResourceService.deleteResource(jar.getId());
            } catch (RuntimeException cleanupFailure) {
                e.addSuppressed(cleanupFailure);
            }
            throw e;
        }
        draftMapper.delete(Wrappers.<FlinkUdfDraft>lambdaQuery()
                .eq(FlinkUdfDraft::getTenantId, tenantId)
                .apply("LOWER(udf_name) = {0}", name.toLowerCase(Locale.ROOT)));
        return toResponse(resource);
    }

    @Transactional
    public void delete(Long id) {
        FlinkUdfResource resource = getRequired(id);
        if (Boolean.TRUE.equals(resource.getSystemBuiltIn())) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "内置学习示例不能删除");
        }
        FlinkJarResource jar = jarResourceService.getRequired(resource.getJarResourceId());
        if (!removeById(resource.getId())) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        jarResourceService.deleteResource(jar.getId());
    }

    private FlinkUdfResource getRequired(Long id) {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        FlinkUdfResource resource = getOne(Wrappers.<FlinkUdfResource>lambdaQuery()
                .eq(FlinkUdfResource::getId, id)
                .eq(FlinkUdfResource::getTenantId, tenantId)
                .last("LIMIT 1"));
        if (resource == null) throw new BusinessException(ResultCode.NOT_FOUND);
        return resource;
    }

    private FlinkUdfResourceResponse toResponse(FlinkUdfResource resource) {
        FlinkJarResource jar = jarResourceService.getRequired(resource.getJarResourceId());
        return FlinkUdfResourceResponse.from(resource, jar.getChecksum(), jar.getStorageUri());
    }
}
