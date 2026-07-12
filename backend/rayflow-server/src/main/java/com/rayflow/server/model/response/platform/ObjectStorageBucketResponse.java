package com.rayflow.server.model.response.platform;

import lombok.Builder;
import lombok.Data;

import java.time.OffsetDateTime;

@Data
@Builder
public class ObjectStorageBucketResponse {

    private String bucket;

    private OffsetDateTime createdAt;
}
