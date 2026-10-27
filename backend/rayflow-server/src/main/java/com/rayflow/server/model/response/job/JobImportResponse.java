package com.rayflow.server.model.response.job;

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
public class JobImportResponse {
    private int importedCount;
    @Builder.Default
    private List<JobResponse> jobs = new ArrayList<>();
    @Builder.Default
    private List<String> warnings = new ArrayList<>();
}
