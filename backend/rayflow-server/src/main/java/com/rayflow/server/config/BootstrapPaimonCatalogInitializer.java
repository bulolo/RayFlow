package com.rayflow.server.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.config.properties.RayflowArtifactProperties;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.entity.Tenant;
import com.rayflow.server.model.entity.Variable;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.security.SecretCipher;
import com.rayflow.server.service.PaimonCatalogService;
import com.rayflow.server.service.TenantService;
import com.rayflow.server.service.VariableService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.Map;

@Slf4j
@Component
@Order(37)
@RequiredArgsConstructor
public class BootstrapPaimonCatalogInitializer implements ApplicationRunner {

    private static final String DEFAULT_TENANT_SLUG = "default";
    private static final String DEFAULT_CATALOG_NAME = "paimon";
    private static final String DEFAULT_VARIABLE_NAME = "rayflow-paimon-catalog";
    private static final String METASTORE_FILESYSTEM = "filesystem";

    private final TenantService tenantService;
    private final PaimonCatalogService paimonCatalogService;
    private final VariableService variableService;
    private final RayflowArtifactProperties artifactProperties;
    private final SecretCipher secretCipher;
    private final ObjectMapper objectMapper;

    @Override
    public void run(ApplicationArguments args) {
        Tenant defaultTenant = tenantService.lambdaQuery()
                .eq(Tenant::getTenantSlug, DEFAULT_TENANT_SLUG)
                .last("LIMIT 1")
                .one();
        if (defaultTenant == null) {
            log.warn("Default tenant does not exist; skip built-in Paimon catalog initialization.");
            return;
        }

        String warehouse = "s3://" + artifactProperties.s3().bucket() + "/paimon";
        String endpoint = requireText(artifactProperties.s3().endpoint(), "RAYFLOW_ARTIFACT_S3_ENDPOINT");
        String accessKey = requireText(artifactProperties.s3().accessKey(), "RAYFLOW_ARTIFACT_S3_ACCESS_KEY");
        String secretKey = requireText(artifactProperties.s3().secretKey(), "RAYFLOW_ARTIFACT_S3_SECRET_KEY");
        String region = StringUtils.hasText(artifactProperties.s3().region()) ? artifactProperties.s3().region() : "us-east-1";
        String pathStyle = Boolean.toString(artifactProperties.s3().pathStyle());

        upsertCatalog(defaultTenant.getId(), warehouse, endpoint, accessKey, secretKey, region, pathStyle);
        upsertVariable(defaultTenant.getId(), warehouse, endpoint, accessKey, secretKey, region, pathStyle);
    }

    private void upsertCatalog(Long tenantId, String warehouse, String endpoint, String accessKey, String secretKey, String region, String pathStyle) {
        PaimonCatalog catalog = paimonCatalogService.lambdaQuery()
                .eq(PaimonCatalog::getTenantId, tenantId)
                .eq(PaimonCatalog::getCatalogName, DEFAULT_CATALOG_NAME)
                .last("LIMIT 1")
                .one();
        if (catalog == null) {
            catalog = new PaimonCatalog();
            catalog.setTenantId(tenantId);
            catalog.setCatalogName(DEFAULT_CATALOG_NAME);
        }

        catalog.setWarehouse(warehouse);
        catalog.setMetastoreType(METASTORE_FILESYSTEM);
        catalog.setOptions(toOptionsJson(endpoint, accessKey, secretCipher.encrypt(secretKey), region, pathStyle));
        catalog.setStatus(ResourceStatus.ACTIVE.value());
        catalog.setDescription("内置 RustFS Paimon Catalog，用于本地快速验证 Paimon SQL 作业。");

        if (catalog.getId() == null) {
            paimonCatalogService.save(catalog);
            log.info("Built-in Paimon catalog created: {}", DEFAULT_CATALOG_NAME);
        } else {
            paimonCatalogService.updateById(catalog);
        }
    }

    private void upsertVariable(Long tenantId, String warehouse, String endpoint, String accessKey, String secretKey, String region, String pathStyle) {
        Variable variable = variableService.lambdaQuery()
                .eq(Variable::getTenantId, tenantId)
                .eq(Variable::getVariableName, DEFAULT_VARIABLE_NAME)
                .last("LIMIT 1")
                .one();
        if (variable == null) {
            variable = new Variable();
            variable.setTenantId(tenantId);
            variable.setVariableName(DEFAULT_VARIABLE_NAME);
        }

        variable.setVariableValue(toCatalogSql(warehouse, endpoint, accessKey, secretKey, region, pathStyle));
        variable.setDescription("内置 RustFS Paimon Catalog 变量：用于 Flink SQL 作业内快速引入默认 Paimon Catalog。");

        if (variable.getId() == null) {
            variableService.save(variable);
            log.info("Built-in Paimon catalog variable created: {}", DEFAULT_VARIABLE_NAME);
        } else {
            variableService.updateById(variable);
        }
    }

    private String toOptionsJson(String endpoint, String accessKey, String secretKey, String region, String pathStyle) {
        Map<String, String> options = new LinkedHashMap<>();
        options.put("type", "paimon");
        options.put("s3.endpoint", endpoint);
        options.put("s3.access-key", accessKey);
        options.put("s3.secret-key", secretKey);
        options.put("s3.path.style.access", pathStyle);
        options.put("s3.region", region);
        options.put("fs.s3a.connection.timeout", "15000");
        options.put("fs.s3a.connection.maximum", "800");
        try {
            return objectMapper.writeValueAsString(options);
        } catch (Exception e) {
            throw new BusinessException(ResultCode.INTERNAL_ERROR.getCode(), "内置 Paimon Catalog 配置序列化失败");
        }
    }

    private static String toCatalogSql(String warehouse, String endpoint, String accessKey, String secretKey, String region, String pathStyle) {
        return """
                CREATE CATALOG paimon WITH (
                  'type' = 'paimon',
                  'warehouse' = '%s',
                  's3.endpoint' = '%s',
                  's3.access-key' = '%s',
                  's3.secret-key' = '%s',
                  's3.path.style.access' = '%s',
                  's3.region' = '%s',
                  'fs.s3a.connection.timeout' = '15000',
                  'fs.s3a.connection.maximum' = '800'
                );

                USE CATALOG paimon;
                """.formatted(warehouse, endpoint, accessKey, secretKey, pathStyle, region);
    }

    private static String requireText(String value, String configName) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(ResultCode.INTERNAL_ERROR.getCode(), configName + " 未配置，无法初始化内置 Paimon Catalog");
        }
        return value.trim();
    }
}
