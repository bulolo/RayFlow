package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlussCatalogMapper;
import com.rayflow.server.model.entity.FlussCatalog;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.List;

/**
 * Fluss Catalog 服务
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FlussCatalogService extends ServiceImpl<FlussCatalogMapper, FlussCatalog> {

    private final TenantAccessService tenantAccessService;

    public List<FlussCatalog> listCurrentTenantCatalogs() {
        return lambdaQuery()
                .eq(FlussCatalog::getTenantId, tenantAccessService.requireCurrentTenantId())
                .orderByDesc(FlussCatalog::getId)
                .list();
    }

    public FlussCatalog getRequired(Long id) {
        FlussCatalog catalog = lambdaQuery()
                .eq(FlussCatalog::getId, id)
                .eq(FlussCatalog::getTenantId, tenantAccessService.requireCurrentTenantId())
                .last("LIMIT 1")
                .one();
        if (catalog == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return catalog;
    }

    public void createCatalog(FlussCatalog catalog) {
        validateCatalog(catalog, null);
        catalog.setTenantId(tenantAccessService.requireCurrentTenantId());
        save(catalog);
    }

    public void updateCatalog(Long id, FlussCatalog catalog) {
        FlussCatalog existing = getRequired(id);
        catalog.setId(existing.getId());
        catalog.setTenantId(existing.getTenantId());
        validateCatalog(catalog, id);
        updateById(catalog);
    }

    public boolean checkCatalog(Long id) {
        FlussCatalog catalog = getById(id);
        if (catalog == null) {
            return false;
        }
        String servers = catalog.getBootstrapServers();
        if (servers == null || servers.isBlank()) {
            return false;
        }
        
        // 解析并测试第一个 bootstrap server 连接性
        String firstServer = servers.split(",")[0].trim();
        String[] parts = firstServer.split(":");
        String host = parts[0];
        int port = 9092; // 默认 Fluss Coordinator / Tablet 端口
        if (parts.length > 1) {
            try {
                port = Integer.parseInt(parts[1]);
            } catch (NumberFormatException e) {
                // Ignore and use default
            }
        }

        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), 2000);
            return true;
        } catch (Exception e) {
            log.warn("Failed to connect to Fluss catalog cluster: {}:{}", host, port, e);
            return false;
        }
    }

    private void validateCatalog(FlussCatalog catalog, Long currentId) {
        Long duplicateCount = lambdaQuery()
                .eq(FlussCatalog::getTenantId, tenantAccessService.requireCurrentTenantId())
                .eq(FlussCatalog::getCatalogName, catalog.getCatalogName())
                .ne(currentId != null, FlussCatalog::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Catalog 名称已存在");
        }
    }
}
