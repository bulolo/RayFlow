package com.rayflow.server.model.response.flink;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@io.swagger.v3.oas.annotations.media.Schema(name = "JobImportResponse")
public class FlinkJobImportResponse {
    private int importedCount;
    @Builder.Default
    private List<FlinkJobResponse> jobs = new ArrayList<>();
}
