package com.rayflow.server.service;

import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import com.rayflow.server.mapper.PaimonCatalogMapper;
import com.rayflow.server.model.entity.PaimonCatalog;
import org.springframework.stereotype.Service;

/**
 * Paimon Catalog 服务
 */
@Service
public class PaimonCatalogService extends ServiceImpl<PaimonCatalogMapper, PaimonCatalog> {
}
