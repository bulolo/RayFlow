package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.enums.FlinkJarLoadTarget;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.request.resource.FlinkUdfBuildRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class FlinkUdfBuildService {

    private static final int MAX_SOURCE_CHARS = 256_000;
    private static final Pattern CLASS_NAME = Pattern.compile("[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)+");
    private static final Pattern FUNCTION_NAME = Pattern.compile("[A-Za-z_][A-Za-z0-9_]{0,127}");
    private static final Pattern VERSION = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,63}");
    private static final Pattern ARTIFACT_NAME = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,127}");

    private final FlinkClusterService flinkClusterService;
    private final FlinkJarResourceService jarResourceService;
    private final ImageBuildWorkerClient workerClient;
    private final TenantAccessService tenantAccessService;

    public FlinkJarResource build(FlinkUdfBuildRequest request) {
        if (request == null || request.getClusterId() == null) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请选择 Flink 运行时");
        }
        String name = trim(request.getUdfName());
        String version = trim(request.getUdfVersion());
        String className = trim(request.getClassName());
        String source = request.getSourceCode();
        String artifactName = trim(request.getArtifactName());
        if (name == null || !FUNCTION_NAME.matcher(name).matches()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "SQL 函数名只能包含 1 到 128 位字母、数字和下划线，且不能以数字开头");
        }
        if (version == null || !VERSION.matcher(version).matches()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "UDF 版本标识不合法");
        }
        if (artifactName == null || !ARTIFACT_NAME.matcher(artifactName).matches()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "UDF JAR 资源标识不合法");
        }
        FlinkCluster cluster = flinkClusterService.getRequiredForTenant(
                request.getClusterId(), tenantAccessService.requireCurrentTenantId());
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
        if (className == null || !CLASS_NAME.matcher(className).matches()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Java 类名必须是完整包名，例如 com.example.MyFunction");
        }

        byte[] jarBytes = workerClient.buildJavaUdf(className, source, flinkVersion);
        FlinkJarResource jar = new FlinkJarResource();
        jar.setResourceName("udf-" + artifactName);
        jar.setResourceVersion(version);
        jar.setCompatibleFlinkVersion(compatibleFlinkVersion);
        jar.setStatus(ResourceStatus.ACTIVE.value());
        jar.setPurpose("Flink Java Scalar UDF: " + name);
        jar.setLoadTarget(FlinkJarLoadTarget.USER_LIB.name());
        jar.setPluginDirectory(null);
        return jarResourceService.uploadGeneratedResource(jarBytes, jar);
    }

    private static String trim(String value) {
        return value == null ? null : value.trim();
    }
}
