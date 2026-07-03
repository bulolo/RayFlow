package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.PaimonCatalogMapper;
import com.rayflow.server.model.entity.PaimonCatalog;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

/**
 * Paimon Catalog 服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PaimonCatalogService extends ServiceImpl<PaimonCatalogMapper, PaimonCatalog> {

    private final ObjectMapper objectMapper;
    private final TenantAccessService tenantAccessService;

    @Value("${rayflow.flink.rest-connect-timeout-ms:3000}")
    private int connectTimeoutMs;

    @Value("${rayflow.flink.rest-read-timeout-ms:10000}")
    private int readTimeoutMs;

    public List<PaimonCatalog> listCurrentTenantCatalogs() {
        return buildTenantCatalogQuery()
                .list();
    }

    public IPage<PaimonCatalog> pageCurrentTenantCatalogs(Page<PaimonCatalog> page) {
        return buildTenantCatalogQuery()
                .page(page);
    }

    private com.baomidou.mybatisplus.extension.conditions.query.LambdaQueryChainWrapper<PaimonCatalog> buildTenantCatalogQuery() {
        return lambdaQuery()
                .eq(PaimonCatalog::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(PaimonCatalog::getId);
    }

    public PaimonCatalog getRequired(Long id) {
        PaimonCatalog catalog = lambdaQuery()
                .eq(PaimonCatalog::getId, id)
                .eq(PaimonCatalog::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (catalog == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return catalog;
    }

    public void createCatalog(PaimonCatalog catalog) {
        validateCatalog(catalog, null);
        catalog.setTenantId(tenantAccessService.requireCurrentTenantId());
        save(catalog);
    }

    public void updateCatalog(Long id, PaimonCatalog catalog) {
        PaimonCatalog existing = getRequired(id);
        catalog.setId(existing.getId());
        catalog.setTenantId(existing.getTenantId());
        validateCatalog(catalog, id);
        updateById(catalog);
    }

    public void deleteCatalog(Long id) {
        getRequired(id);
        if (!removeById(id)) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
    }

    public boolean checkCatalog(Long id) {
        PaimonCatalog catalog = getRequired(id);
        String endpoint = extractEndpoint(catalog);
        if (endpoint != null) {
            return checkHttpEndpoint(endpoint);
        }
        if (catalog.getWarehouse() != null && catalog.getWarehouse().startsWith("file://")) {
            return Files.exists(Path.of(URI.create(catalog.getWarehouse())));
        }
        return false;
    }

    private void validateCatalog(PaimonCatalog catalog, Long currentId) {
        if (catalog.getOptions() != null && !catalog.getOptions().isBlank()) {
            try {
                objectMapper.readTree(catalog.getOptions());
            } catch (Exception e) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Options 必须是合法 JSON");
            }
        }

        Long duplicateCount = lambdaQuery()
                .eq(PaimonCatalog::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(PaimonCatalog::getCatalogName, catalog.getCatalogName())
                .ne(currentId != null, PaimonCatalog::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Catalog 名称已存在");
        }
    }

    private String extractEndpoint(PaimonCatalog catalog) {
        if (catalog.getOptions() == null || catalog.getOptions().isBlank()) {
            return null;
        }
        try {
            Map<String, String> options = objectMapper.readValue(catalog.getOptions(), new TypeReference<>() {});
            String endpoint = options.get("s3.endpoint");
            if (endpoint == null || endpoint.isBlank()) {
                endpoint = options.get("fs.s3a.endpoint");
            }
            return endpoint == null || endpoint.isBlank() ? null : endpoint.trim();
        } catch (Exception e) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Options 必须是合法 JSON");
        }
    }

    private boolean checkHttpEndpoint(String endpoint) {
        try {
            URL url = URI.create(endpoint).toURL();
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(connectTimeoutMs);
            connection.setReadTimeout(readTimeoutMs);
            connection.connect();
            int code = connection.getResponseCode();
            return (code >= 200 && code < 400) || code == HttpURLConnection.HTTP_FORBIDDEN;
        } catch (IOException | IllegalArgumentException e) {
            log.warn("Paimon catalog endpoint unreachable: {}", endpoint);
            return false;
        }
    }
}
