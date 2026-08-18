package com.rayflow.flink.sqlrunner;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

final class PreviewResultCallbackClient implements AutoCloseable {

    private static final String TOKEN_HEADER = "X-RayFlow-Preview-Token";
    private final String callbackUrl;
    private final String callbackToken;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    PreviewResultCallbackClient(String callbackUrl, String callbackToken) {
        this.callbackUrl = callbackUrl;
        this.callbackToken = callbackToken;
    }

    void publish(String payload) {
        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(callbackUrl))
                    .timeout(Duration.ofSeconds(10))
                    .header("Content-Type", "application/json")
                    .header(TOKEN_HEADER, callbackToken == null ? "" : callbackToken)
                    .POST(HttpRequest.BodyPublishers.ofString(payload))
                    .build();
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new IllegalStateException("HTTP " + response.statusCode() + ": " + response.body());
            }
        } catch (Exception e) {
            throw new RuntimeException("Failed to publish preview result to RayFlow Collector: " + e.getMessage(), e);
        }
    }

    @Override
    public void close() {
        // java.net.http.HttpClient has no close operation on Java 17.
    }
}
