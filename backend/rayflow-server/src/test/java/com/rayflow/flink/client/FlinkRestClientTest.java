package com.rayflow.flink.client;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withResourceNotFound;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class FlinkRestClientTest {

    @Test
    void reportsMissingJobOnlyAfterSuccessfulOverviewLookup() {
        FlinkRestClient client = new FlinkRestClient("http://flink:8081");
        MockRestServiceServer server = MockRestServiceServer.bindTo(client.getRestTemplate()).build();
        server.expect(once(), requestTo("http://flink:8081/jobs/missing-job"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withResourceNotFound());
        server.expect(once(), requestTo("http://flink:8081/jobs/overview"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("{\"jobs\":[]}", MediaType.APPLICATION_JSON));

        assertThrows(FlinkRestClient.FlinkJobNotFoundException.class,
                () -> client.getJobState("missing-job"));
        server.verify();
    }

    @Test
    void keepsUnknownStateForMalformedOverviewResponse() {
        FlinkRestClient client = new FlinkRestClient("http://flink:8081");
        MockRestServiceServer server = MockRestServiceServer.bindTo(client.getRestTemplate()).build();
        server.expect(once(), requestTo("http://flink:8081/jobs/missing-job"))
                .andRespond(withResourceNotFound());
        server.expect(once(), requestTo("http://flink:8081/jobs/overview"))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));

        assertNull(client.getJobState("missing-job"));
        server.verify();
    }

    @Test
    void propagatesOverviewConnectivityFailure() {
        FlinkRestClient client = new FlinkRestClient("http://flink:8081");
        MockRestServiceServer server = MockRestServiceServer.bindTo(client.getRestTemplate()).build();
        server.expect(once(), requestTo("http://flink:8081/jobs/missing-job"))
                .andRespond(withResourceNotFound());
        server.expect(once(), requestTo("http://flink:8081/jobs/overview"))
                .andRespond(withServerError());

        assertThrows(Exception.class, () -> client.getJobState("missing-job"));
        server.verify();
    }

    @Test
    void readsFlink22ExceptionHistory() {
        FlinkRestClient client = new FlinkRestClient("http://flink:8081");
        MockRestServiceServer server = MockRestServiceServer.bindTo(client.getRestTemplate()).build();
        server.expect(once(), requestTo("http://flink:8081/jobs/failed-job/exceptions"))
                .andRespond(withSuccess("""
                        {"exceptionHistory":{"entries":[{"stacktrace":"java.lang.RuntimeException: preview failed"}]}}
                        """, MediaType.APPLICATION_JSON));

        assertEquals("java.lang.RuntimeException: preview failed", client.getJobExceptionLog("failed-job"));
        server.verify();
    }
}
