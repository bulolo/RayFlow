package com.rayflow.flink.sqlrunner;

import org.apache.flink.configuration.Configuration;
import org.apache.flink.table.api.ValidationException;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class HttpBatchSourceTest {

    @Test
    void checksBusinessSuccessAndLimitsNestedRows() throws Exception {
        var settings = settings(Map.of(
                "http.url", "https://example.test/",
                "http.response.records.path", "$.data.items",
                "http.response.success.path", "$.code",
                "http.response.success.value", "\"ok\"",
                "http.response.max-rows", "1"));
        var rows = HttpBatchSource.extractRecords(bytes("{\"code\":\"ok\",\"data\":{\"items\":[{\"id\":1}]}}"), settings);
        assertEquals(1, rows.size());
        assertEquals(1, rows.get(0).path("id").asInt());
        assertThrows(IOException.class, () -> HttpBatchSource.extractRecords(
                bytes("{\"code\":\"failed\",\"data\":{\"items\":[{}]}}"), settings));
        assertThrows(IOException.class, () -> HttpBatchSource.extractRecords(
                bytes("{\"code\":\"ok\",\"data\":{\"items\":[{},{}]}}"), settings));
    }

    @Test
    void allowsEmptyArrayOnlyWhenConfiguredAndRejectsWrongShape() throws Exception {
        var defaults = settings(Map.of("http.url", "https://example.test/"));
        var allowingEmpty = settings(Map.of(
                "http.url", "https://example.test/", "http.response.empty-policy", "allow"));
        assertThrows(IOException.class, () -> HttpBatchSource.extractRecords(bytes("[]"), defaults));
        assertEquals(0, HttpBatchSource.extractRecords(bytes("[]"), allowingEmpty).size());
        assertThrows(IOException.class, () -> HttpBatchSource.extractRecords(bytes("{}"), allowingEmpty));
        assertThrows(IOException.class, () -> HttpBatchSource.extractRecords(bytes("[{},1]"), defaults));
    }

    @Test
    void skipsExecutionWhenAlreadyCanceled() throws Exception {
        var source = new HttpBatchSource(null, null, null);
        source.cancel();
        source.run(null);
    }

    @Test
    void encodesQueryValuesAndPreservesExistingQuery() throws Exception {
        var settings = settings(Map.of("http.url", "https://example.test/path?source=demo",
                "http.request.query", "{\"q\":\"a & b=c\",\"status\":[\"open\",\"hold\"],\"empty\":[]}"));
        var request = HttpBatchSource.createRequest(settings);
        assertEquals("GET", request.method());
        assertEquals("source=demo&q=a%20%26%20b%3Dc&status=open&status=hold", request.uri().getRawQuery());
    }

    @Test
    void buildsBasicAuthForHttpsAndRejectsCleartextHttp() {
        var settings = settings(Map.of(
                "http.url", "https://example.test/input",
                "http.method", "POST",
                "http.request.body", "{\"type\":\"demo\"}",
                "http.auth.type", "basic",
                "http.auth.username", "demo",
                "http.auth.password", "test"));
        var request = HttpBatchSource.createRequest(settings);
        assertEquals("POST", request.method());
        assertEquals("Basic ZGVtbzp0ZXN0", request.headers().firstValue("Authorization").orElseThrow());
        assertThrows(ValidationException.class, () -> settings(Map.of(
                "http.url", "http://example.test/",
                "http.auth.type", "basic",
                "http.auth.username", "demo",
                "http.auth.password", "test")));
    }

    private static byte[] bytes(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }

    private static HttpBatchTableSourceFactory.Settings settings(Map<String, String> options) {
        return HttpBatchTableSourceFactory.readSettings(Configuration.fromMap(options));
    }
}
