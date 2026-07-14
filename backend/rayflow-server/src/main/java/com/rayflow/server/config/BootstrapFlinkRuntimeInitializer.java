package com.rayflow.server.config;

import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.service.FlinkClusterService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@Order(30)
@RequiredArgsConstructor
public class BootstrapFlinkRuntimeInitializer implements ApplicationRunner {
    private static final String PLATFORM_SCOPE = "PLATFORM";

    private final FlinkClusterService flinkClusterService;
    private final RayflowFlinkProperties flinkProperties;

    @Override
    public void run(ApplicationArguments args) {
        RayflowFlinkProperties.BuiltinRuntime builtinRuntime = flinkProperties.builtinRuntime();
        FlinkCluster runtime = flinkClusterService.lambdaQuery()
                .eq(FlinkCluster::getClusterName, BuiltinResourceNames.FLINK_RUNTIME)
                .eq(FlinkCluster::getClusterScope, PLATFORM_SCOPE)
                .last("LIMIT 1")
                .one();

        if (runtime == null) {
            runtime = new FlinkCluster();
            runtime.setClusterName(BuiltinResourceNames.FLINK_RUNTIME);
            runtime.setClusterScope(PLATFORM_SCOPE);
            runtime.setTenantId(null);
        }

        runtime.setClusterType("standalone");
        runtime.setDeploymentMode("session");
        runtime.setAddress(builtinRuntime.address());
        runtime.setGatewayAddress(builtinRuntime.gatewayAddress());
        runtime.setStatus(ResourceStatus.RUNNING.value());
        runtime.setGatewayStatus(ResourceStatus.RUNNING.value());
        runtime.setFlinkVersion(builtinRuntime.version());
        runtime.setImage(builtinRuntime.image());
        runtime.setImagePullPolicy("IfNotPresent");
        runtime.setServiceExposureType(null);
        runtime.setNamespaceName(null);
        runtime.setServiceAccount(null);
        runtime.setKubeConfigRef(null);
        runtime.setPodTemplate(null);
        runtime.setDefaultParallelism(1);
        runtime.setJarBaseline("RAYFLOW_MANAGED");
        runtime.setDescription("内置运行时");

        if (runtime.getId() == null) {
            flinkClusterService.save(runtime);
            log.info("Built-in Flink runtime created: {}", BuiltinResourceNames.FLINK_RUNTIME);
        } else {
            flinkClusterService.updateById(runtime);
        }
    }
}
