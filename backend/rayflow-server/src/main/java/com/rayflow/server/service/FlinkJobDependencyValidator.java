package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.constants.PaimonCdcActions;
import com.rayflow.server.model.entity.FlinkJob;
import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.enums.FlinkJarLoadTarget;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Locale;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class FlinkJobDependencyValidator {

    private static final String PAIMON_ACTION_MAIN_CLASS = "org.apache.paimon.flink.action.FlinkActions";
    private static final Set<String> BUILTIN_GLOBAL_RESOURCES = Set.of(
            BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE,
            BuiltinResourceNames.FLINK_HADOOP_JAR_RESOURCE);

    private final FlinkJarResourceService flinkJarResourceService;

    public List<FlinkJarResource> validate(FlinkJob job, String flinkVersion) {
        List<FlinkJarResource> resources = flinkJarResourceService.resolveActiveResourcesForTenant(
                job.getDependencyRefs(), job.getTenantId());
        flinkJarResourceService.validateFlinkCompatibility(resources, flinkVersion);
        validatePaimonAction(job, resources, false, false);
        return resources;
    }

    /**
     * Resolves dependencies that must be distributed with a Standalone Session job.
     * RUNTIME_MANAGED Standalone clusters own all dependencies, so RayFlow should not
     * submit additional dependency JARs. RAYFLOW_MANAGED clusters only own RayFlow's
     * baseline resources, so submitting them again would create duplicate classes.
     */
    public List<FlinkJarResource> validateStandaloneJobResources(FlinkJob job, FlinkCluster cluster) {
        if ("RUNTIME_MANAGED".equalsIgnoreCase(cluster.getJarBaseline())) {
            validatePaimonAction(job, List.of(), true, true);
            return List.of();
        }
        List<FlinkJarResource> resources = flinkJarResourceService.resolveActiveResourcesForTenant(
                job.getDependencyRefs(), job.getTenantId());
        flinkJarResourceService.validateFlinkCompatibility(resources, cluster.getFlinkVersion());
        if (!"RAYFLOW_MANAGED".equalsIgnoreCase(cluster.getJarBaseline())) {
            validatePaimonAction(job, resources, false, false);
            return resources;
        }
        validatePaimonAction(job, resources, true, false);
        return resources.stream()
                .filter(resource -> !("PLATFORM".equalsIgnoreCase(resource.getResourceScope())
                        && FlinkJarLoadTarget.from(resource.getLoadTarget()) == FlinkJarLoadTarget.FLINK_LIB
                        && BUILTIN_GLOBAL_RESOURCES.contains(resource.getResourceName())))
                .toList();
    }

    private void validatePaimonAction(
            FlinkJob job,
            List<FlinkJarResource> resources,
            boolean baselineInstalled,
            boolean runtimeManaged) {
        if (!"JAR".equalsIgnoreCase(job.getJobType())
                || !PAIMON_ACTION_MAIN_CLASS.equals(job.getMainClass() == null ? "" : job.getMainClass().trim())) {
            return;
        }
        if (job.getJarUri() == null
                || !job.getJarUri().toLowerCase(Locale.ROOT).contains("paimon-flink-action")) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "Paimon Action 作业的主 JAR 必须选择 paimon-flink-action");
        }
        if (!baselineInstalled) {
            require(resources,
                    BuiltinResourceNames.PAIMON_FLINK_JAR_RESOURCE,
                    BuiltinResourceNames.PAIMON_FLINK_JAR_VERSION);
        }

        String args = job.getArgs() == null ? "" : job.getArgs().trim();
        PaimonCdcActions.ConnectorDependency connector = PaimonCdcActions.resolve(args);
        if (connector == null && PaimonCdcActions.looksLikeCdcAction(args)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "不支持的 Paimon CDC Action: " + PaimonCdcActions.actionName(args));
        }
        if (connector == null) {
            return;
        }
        if (runtimeManaged) {
            return;
        }
        require(resources,
                BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_RESOURCE,
                BuiltinResourceNames.PAIMON_FLINK_CDC_JAR_VERSION);
        require(resources, connector.resourceName(), connector.resourceVersion());
        if (connector.mysqlDriverRequired()) {
            require(resources,
                    BuiltinResourceNames.MYSQL_DRIVER_JAR_RESOURCE,
                    BuiltinResourceNames.MYSQL_DRIVER_JAR_VERSION);
        }
    }

    private void require(List<FlinkJarResource> resources, String resourceName, String resourceVersion) {
        boolean present = resources.stream().anyMatch(resource -> resourceName.equals(resource.getResourceName())
                && resourceVersion.equals(resource.getResourceVersion()));
        if (!present) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "Paimon CDC 作业缺少指定版本 JAR 依赖: " + resourceName + ":" + resourceVersion);
        }
    }
}
