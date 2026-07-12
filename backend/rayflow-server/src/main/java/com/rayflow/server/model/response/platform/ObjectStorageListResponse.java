package com.rayflow.server.model.response.platform;

import lombok.Builder;
import lombok.Data;

import java.util.List;

@Data
@Builder
public class ObjectStorageListResponse {

    private String bucket;

    private List<ObjectStorageBucketResponse> buckets;

    private String currentPath;

    private String parentPath;

    private String currentUri;

    private List<ObjectStorageEntryResponse> entries;
}
