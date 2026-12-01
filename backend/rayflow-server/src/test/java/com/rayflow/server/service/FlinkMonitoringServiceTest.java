package com.rayflow.server.service;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FlinkMonitoringServiceTest {
    private static final List<String> NAMESPACES = List.of("flink-prod", "flink-dev");
    private static final String APP_SELECTOR = FlinkMonitoringService.selector("flink-prod", "orders-app", NAMESPACES);

    @Test
    void querySelectorRequiresTheSingleSelectedApplication() {
        assertEquals("{namespace=\"flink-prod\",app=\"orders-app\"}", APP_SELECTOR);
    }

    @Test
    void alignsRangesAndKeepsTheRequestedEndAcrossSeparateMetricCalls() {
        assertEquals(1_800, FlinkMonitoringService.alignedQueryEnd(1_829, null, 30));
        assertEquals(1_800, FlinkMonitoringService.alignedQueryEnd(1_829, 1_805L, 30));
        assertEquals(1_800, FlinkMonitoringService.alignedQueryEnd(1_851, 1_805L, 30));
        assertEquals(1_800, FlinkMonitoringService.alignedQueryEnd(1_829, 1_840L, 30));
        assertEquals(1_800, FlinkMonitoringService.alignedQueryEnd(1_919, null, 120));
    }

    @Test
    void everyMetricUsesTheSelectedApplicationSelector() {
        List<String> metrics = List.of(
                "tmCpu", "tmHeapUsedGiB", "tmHeapMaxGiB", "tmHeapUsagePercent", "tmGcTimeMsPerSecond",
                "jmCpu", "jmHeapUsedGiB", "jmHeapMaxGiB", "jmHeapUsagePercent", "recordsIn", "recordsOut",
                "taskBusyPercent", "taskIdlePercent", "backpressure", "checkpointDuration", "checkpointAge",
                "failedCheckpoints", "restarts");

        for (String metric : metrics) {
            String expression = FlinkMonitoringService.metricExpression(metric, APP_SELECTOR);
            assertTrue(expression.contains(APP_SELECTOR), () -> metric + " must filter by the selected Flink deployment: " + expression);
        }
    }

    @Test
    void appOptionsMatchTheDashboardActiveJobManagerFilter() {
        assertEquals("up{job=\"monitoring/flink-metrics\",component=\"jobmanager\",namespace=\"flink-prod\"} == 1",
                FlinkMonitoringService.activeJobManagerAppExpression(FlinkMonitoringService.selector("flink-prod", null, NAMESPACES)));
        assertTrue(FlinkMonitoringService.activeJobManagerAppExpression(APP_SELECTOR).contains("component=\"jobmanager\""));
        assertFalse(FlinkMonitoringService.activeJobManagerAppExpression(APP_SELECTOR).contains("job_name="));
    }
}
