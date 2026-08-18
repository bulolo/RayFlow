package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class FlinkSqlGatewayPreviewServiceTest {

    @Test
    void notReadyResultPageMustBePolledAgainEvenWhenTokenRemainsZero() {
        assertThat(FlinkSqlGatewayPreviewService.isResultNotReady(Map.of(
                "resultType", "NOT_READY",
                "nextResultUri", "/v1/sessions/session/operations/operation/result/0"
        ))).isTrue();
        assertThat(FlinkSqlGatewayPreviewService.isResultNotReady(Map.of("resultType", "PAYLOAD"))).isFalse();
    }

}
