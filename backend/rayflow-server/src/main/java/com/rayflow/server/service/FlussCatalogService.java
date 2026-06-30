package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.FlussCatalogMapper;
import com.rayflow.server.model.entity.FlussCatalog;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.net.InetSocketAddress;
import java.net.Socket;

/**
 * Fluss Catalog 服务
 */
@Slf4j
@Service
public class FlussCatalogService extends ServiceImpl<FlussCatalogMapper, FlussCatalog> {

    public FlussCatalog getRequired(Long id) {
        FlussCatalog catalog = getById(id);
        if (catalog == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return catalog;
    }

    public void createCatalog(FlussCatalog catalog) {
        validateCatalog(catalog, null);
        save(catalog);
    }

    public void updateCatalog(Long id, FlussCatalog catalog) {
        if (getById(id) == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        catalog.setId(id);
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
                .eq(FlussCatalog::getCatalogName, catalog.getCatalogName())
                .ne(currentId != null, FlussCatalog::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Catalog 名称已存在");
        }
    }
}
