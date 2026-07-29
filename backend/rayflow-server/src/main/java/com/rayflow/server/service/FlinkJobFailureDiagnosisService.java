package com.rayflow.server.service;

import com.rayflow.flink.client.FlinkRestClient;
import com.rayflow.server.config.properties.RayflowFlinkProperties;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.service.submit.K8sOperatorApplicationSubmitter;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

@Slf4j
@Service
@RequiredArgsConstructor
public class FlinkJobFailureDiagnosisService {

    private final K8sOperatorApplicationSubmitter k8sOperatorApplicationSubmitter;
    private final RayflowFlinkProperties flinkProperties;

    public String resolveFailureLog(
            FlinkCluster cluster,
            String flinkJobId,
            String k8sDeploymentName,
            String existingErrorLog) {
        if (StringUtils.hasText(existingErrorLog) || cluster == null || !StringUtils.hasText(flinkJobId)) {
            return existingErrorLog;
        }
        if (FlinkK8sMode.isApplication(cluster)) {
            return resolveK8sFailureLog(cluster, flinkJobId, k8sDeploymentName);
        }
        return resolveRestFailureLog(cluster.getAddress(), flinkJobId);
    }

    private String resolveK8sFailureLog(FlinkCluster cluster, String flinkJobId, String deploymentName) {
        if (!StringUtils.hasText(deploymentName)) {
            return null;
        }
        try (K8sOperatorApplicationSubmitter.RestPortForward forward =
                     k8sOperatorApplicationSubmitter.openRestPortForward(cluster, deploymentName)) {
            return resolveRestFailureLog(forward.baseUrl(), flinkJobId);
        } catch (Exception e) {
            log.warn("Failed to resolve K8s Flink job failure log: deployment={}, flinkJobId={}, error={}",
                    deploymentName, flinkJobId, e.getMessage());
            return null;
        }
    }

    private String resolveRestFailureLog(String restAddress, String flinkJobId) {
        if (!StringUtils.hasText(restAddress)) {
            return null;
        }
        try {
            return new FlinkRestClient(
                    restAddress,
                    flinkProperties.restConnectTimeoutMs(),
                    flinkProperties.restReadTimeoutMs())
                    .getJobExceptionLog(flinkJobId);
        } catch (Exception e) {
            log.warn("Failed to resolve Flink job failure log: flinkJobId={}, error={}",
                    flinkJobId, e.getMessage());
            return null;
        }
    }
}
