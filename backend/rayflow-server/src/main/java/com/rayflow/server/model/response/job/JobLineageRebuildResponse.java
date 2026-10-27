package com.rayflow.server.model.response.job;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class JobLineageRebuildResponse {
    private int processedJobCount;
    private int relationCount;
}
