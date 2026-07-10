package com.rayflow.server.service.submit;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.security.SecretCipher;
import io.fabric8.kubernetes.client.Config;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.KubernetesClientBuilder;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.nio.file.Files;
import java.nio.file.Paths;

@Component
@RequiredArgsConstructor
public class KubernetesClientFactory {

    private final SecretCipher secretCipher;

    public KubernetesClient create(FlinkCluster cluster, String namespace) {
        Config config;
        String kubeConfigRef = secretCipher.decrypt(cluster.getKubeConfigRef());
        try {
            if (!StringUtils.hasText(kubeConfigRef)) {
                config = Config.autoConfigure(null);
            } else if (kubeConfigRef.contains("apiVersion:") && kubeConfigRef.contains("clusters:")) {
                config = Config.fromKubeconfig(kubeConfigRef);
            } else {
                config = Config.fromKubeconfig(Files.readString(Paths.get(kubeConfigRef.trim())));
            }
            config.setNamespace(namespace);
            config.setConnectionTimeout(5000);
            config.setRequestTimeout(10000);
            return new KubernetesClientBuilder().withConfig(config).build();
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kube Config 解析失败: " + e.getMessage(), e);
        }
    }
}
