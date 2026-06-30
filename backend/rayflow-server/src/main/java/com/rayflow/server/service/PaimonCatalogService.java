package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.PaimonCatalogMapper;
import com.rayflow.server.model.entity.PaimonCatalog;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * Paimon Catalog 服务
 */
@Service
@RequiredArgsConstructor
public class PaimonCatalogService extends ServiceImpl<PaimonCatalogMapper, PaimonCatalog> {

    private final ObjectMapper objectMapper;

    public PaimonCatalog getRequired(Long id) {
        PaimonCatalog catalog = getById(id);
        if (catalog == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        return catalog;
    }

    public void createCatalog(PaimonCatalog catalog) {
        validateCatalog(catalog, null);
        save(catalog);
    }

    public void updateCatalog(Long id, PaimonCatalog catalog) {
        if (getById(id) == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        catalog.setId(id);
        validateCatalog(catalog, id);
        updateById(catalog);
    }

    public void deleteCatalog(Long id) {
        if (!removeById(id)) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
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
                .eq(PaimonCatalog::getCatalogName, catalog.getCatalogName())
                .ne(currentId != null, PaimonCatalog::getId, currentId)
                .count();
        if (duplicateCount > 0) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Catalog 名称已存在");
        }
    }
}
