package com.rayflow.server.model.response.flink;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Always-present response envelope; activeBaseline is absent when none was uploaded. */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class FlinkJobBaselineStateResponse {
    private FlinkJobBaselineResponse activeBaseline;
}
