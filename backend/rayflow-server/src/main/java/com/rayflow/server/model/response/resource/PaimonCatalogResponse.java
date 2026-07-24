package com.rayflow.server.model.response.resource;

import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.constants.BuiltinResourceNames;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class PaimonCatalogResponse {

    private Long id;
    private String catalogName;
    private String warehouse;
    private String metastoreType;
    private String options;
    private String connectionStatus;
    private String status;
    private String description;
    private Boolean systemBuiltIn;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public static PaimonCatalogResponse from(PaimonCatalog catalog) {
        return PaimonCatalogResponse.builder()
                .id(catalog.getId())
                .catalogName(catalog.getCatalogName())
                .warehouse(catalog.getWarehouse())
                .metastoreType(catalog.getMetastoreType())
                .options(catalog.getOptions())
                .connectionStatus(catalog.getConnectionStatus())
                .status(catalog.getStatus())
                .description(catalog.getDescription())
                .systemBuiltIn(BuiltinResourceNames.PAIMON_CATALOG.equals(catalog.getCatalogName()))
                .createdAt(catalog.getCreatedAt())
                .updatedAt(catalog.getUpdatedAt())
                .build();
    }
}
