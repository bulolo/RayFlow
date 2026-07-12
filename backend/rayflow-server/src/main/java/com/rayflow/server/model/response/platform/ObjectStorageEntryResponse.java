package com.rayflow.server.model.response.platform;

import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@Builder
public class ObjectStorageEntryResponse {

    private String name;

    private String path;

    private String uri;

    private String type;

    private Long size;

    private String etag;

    private Boolean systemBuiltIn;

    private OffsetDateTime lastModified;
}
