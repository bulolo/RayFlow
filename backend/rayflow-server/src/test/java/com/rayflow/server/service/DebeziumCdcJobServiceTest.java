package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.DebeziumCdcJobDeploymentMapper;
import com.rayflow.server.model.entity.DebeziumCdcJob;
import com.rayflow.server.model.entity.DebeziumConnector;
import com.rayflow.server.model.enums.ResourceStatus;
import org.junit.jupiter.api.Test;

import java.net.URI;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;

class DebeziumCdcJobServiceTest {

    private final DebeziumConnectorService connectorService = new DebeziumConnectorService(
            mock(TenantAccessService.class),
            mock(DebeziumCdcJobDeploymentMapper.class),
            new ObjectMapper());
    private final DebeziumCdcJobService service = new DebeziumCdcJobService(
            mock(TenantAccessService.class),
            connectorService,
            mock(DebeziumCdcJobDeploymentMapper.class),
            new ObjectMapper());

    @Test
    void normalizeConfigInjectsKafkaConnectRequiredFields() {
        DebeziumCdcJob job = job();
        job.setConfig("{\"database.hostname\":\"mysql\",\"tasks.max\":\"1\"}");

        String normalized = service.normalizeConfig(job);

        org.assertj.core.api.Assertions.assertThat(normalized)
                .contains("\"name\" : \"mysql inventory\"")
                .contains("\"connector.class\" : \"io.debezium.connector.mysql.MySqlConnector\"")
                .contains("\"database.hostname\" : \"mysql\"");
    }

    @Test
    void blankStatusDefaultsToActive() {
        assertEquals(ResourceStatus.ACTIVE.value(), service.normalizeStatus(null));
        assertEquals(ResourceStatus.ACTIVE.value(), service.normalizeStatus(" "));
        assertEquals(ResourceStatus.INACTIVE.value(), service.normalizeStatus(ResourceStatus.INACTIVE.value()));
    }

    @Test
    void jobNameIsEncodedInKafkaConnectUri() {
        DebeziumConnector connector = connector();
        DebeziumCdcJob job = job();

        URI uri = service.resolveJobUri(connector, job, "/config");

        assertEquals("http://connect:8083/connectors/mysql%20inventory/config", uri.toString());
    }

    private static DebeziumConnector connector() {
        DebeziumConnector connector = new DebeziumConnector();
        connector.setId(7L);
        connector.setConnectorName("connect-dev");
        connector.setConnectUrl("http://connect:8083/");
        return connector;
    }

    private static DebeziumCdcJob job() {
        DebeziumCdcJob job = new DebeziumCdcJob();
        job.setJobName("mysql inventory");
        job.setConnectorClass("io.debezium.connector.mysql.MySqlConnector");
        return job;
    }
}
