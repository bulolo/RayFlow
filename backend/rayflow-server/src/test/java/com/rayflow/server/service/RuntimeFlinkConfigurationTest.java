package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class RuntimeFlinkConfigurationTest {
    private static final String MEMORY = """
        {"jobmanager.memory.heap.size":"4096m","jobmanager.memory.off-heap.size":"512m",
         "jobmanager.memory.jvm-metaspace.size":"512m","jobmanager.memory.jvm-overhead.min":"1024m",
         "jobmanager.memory.jvm-overhead.max":"1024m"}
        """;

    @Test void acceptsSixGiBButRejectsSmallerApplicationOverride() {
        var config = RuntimeFlinkConfiguration.parseRuntime(MEMORY);
        assertDoesNotThrow(() -> RuntimeFlinkConfiguration.validateJobManagerMemory(config, "6Gi"));
        assertThrows(BusinessException.class, () -> RuntimeFlinkConfiguration.validateJobManagerMemory(config, "4Gi"));
        assertThrows(BusinessException.class, () -> RuntimeFlinkConfiguration.validateJobManagerMemory(config, "8Gi"));
    }
    @Test void rejectsMalformedAndManagedConfiguration() {
        for (String json : new String[]{"[]", "null", "{", "{\"x\":null}", "{\"x\":{}}", "{\"x\":1,\"x\":2}",
                "{\"jobmanager.memory.process.size\":\"6g\"}", "{\"taskmanager.numberOfTaskSlots\":4}",
                "{\"kubernetes.namespace\":\"other\"}"}) {
            assertThrows(BusinessException.class, () -> RuntimeFlinkConfiguration.parseRuntime(json), json);
        }
    }
    @Test void derivesOffHeapWhenHeapAndFlinkMemoryAreExplicit() {
        var config = RuntimeFlinkConfiguration.parseRuntime("{\"jobmanager.memory.heap.size\":\"4g\",\"jobmanager.memory.flink.size\":\"5g\"}");
        assertDoesNotThrow(() -> RuntimeFlinkConfiguration.validateJobManagerMemory(config, "6Gi"));
        config.put("jobmanager.memory.off-heap.size", "128m");
        assertThrows(BusinessException.class, () -> RuntimeFlinkConfiguration.validateJobManagerMemory(config, "6Gi"));
    }
    @Test void normalizesScalarsAndClearsConfiguration() {
        assertEquals("{}", RuntimeFlinkConfiguration.normalize(" "));
        assertEquals("true", RuntimeFlinkConfiguration.parseRuntime("{\"web.cancel.enable\":true}").get("web.cancel.enable"));
    }
    @Test void derivesHeapAndRejectsInvalidOverhead() {
        assertDoesNotThrow(() -> RuntimeFlinkConfiguration.validateJobManagerMemory(
                RuntimeFlinkConfiguration.parseRuntime("{\"jobmanager.memory.off-heap.size\":\"512m\"}"), "2Gi"));
        for (String json : new String[]{"{\"jobmanager.memory.off-heap.size\":\"4g\"}",
                "{\"jobmanager.memory.jvm-overhead.fraction\":1}", "{\"jobmanager.memory.heap.size\":\"-1m\"}",
                "{\"jobmanager.memory.jvm-overhead.min\":\"2g\",\"jobmanager.memory.jvm-overhead.max\":\"1g\"}"}) {
            assertThrows(BusinessException.class, () -> RuntimeFlinkConfiguration.validateJobManagerMemory(
                    RuntimeFlinkConfiguration.parseRuntime(json), "2Gi"));
        }
    }
}
