package com.rayflow.server.model.response.platform;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class ObjectStorageContentResponse {

    private String bucket;

    private String path;

    private String uri;

    private String name;

    private String contentType;

    private Long size;

    private Boolean truncated;

    private Boolean viewable;

    private String content;

    private String message;
}
