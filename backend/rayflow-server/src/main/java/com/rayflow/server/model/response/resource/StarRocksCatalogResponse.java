package com.rayflow.server.model.response.resource;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class StarRocksCatalogResponse {
    private String catalogName;
    private String catalogType;
    private String comment;
}
