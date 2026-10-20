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
    private static final Pattern ARTIFACT_NAME = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,127}");

    private final FlinkClusterService flinkClusterService;
    private final FlinkJarResourceService jarResourceService;
    private final ImageBuildWorkerClient workerClient;

    public FlinkJarResource build(FlinkUdfBuildRequest request) {
        String name = request.getUdfName().trim();
        String version = request.getUdfVersion().trim();
        String className = request.getClassName().trim();
        String source = request.getSourceCode();
        String artifactName = request.getArtifactName();
        if (artifactName == null || !ARTIFACT_NAME.matcher(artifactName).matches()) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "UDF JAR 资源标识不合法");
        }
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
}
