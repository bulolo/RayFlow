package com.rayflow.server.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.mapper.DebeziumCdcJobMapper;
import com.rayflow.server.mapper.DebeziumCdcJobDeploymentMapper;
import com.rayflow.server.model.entity.DebeziumConnector;
import com.rayflow.server.model.enums.ResourceStatus;
import com.rayflow.server.model.response.resource.DebeziumRemoteConnectorResponse;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;

class DebeziumConnectorServiceTest {

    private final DebeziumConnectorService service = new DebeziumConnectorService(
            mock(TenantAccessService.class),
            mock(DebeziumCdcJobMapper.class),
            mock(DebeziumCdcJobDeploymentMapper.class),
            new ObjectMapper());

    @Test
    void blankStatusDefaultsToActive() {
        assertEquals(ResourceStatus.ACTIVE.value(), service.normalizeStatus(null));
        assertEquals(ResourceStatus.ACTIVE.value(), service.normalizeStatus(" "));
        assertEquals(ResourceStatus.INACTIVE.value(), service.normalizeStatus(ResourceStatus.INACTIVE.value()));
    }

    @Test
    void resolvesKafkaConnectBaseUri() {
        DebeziumConnector connector = connector();

        URI uri = service.resolveConnectUri(connector, "/connectors");

        assertEquals("http://connect:8083/connectors", uri.toString());
    }

    @Test
    void resolvesRemoteConnectorUriWithEncodedName() {
        DebeziumConnector connector = connector();

        URI uri = service.resolveRemoteConnectorUri(connector, "mysql inventory", "/restart?includeTasks=true");

        assertEquals("http://connect:8083/connectors/mysql%20inventory/restart?includeTasks=true", uri.toString());
    }

    @Test
    void parsesExpandedKafkaConnectConnectorStatus() throws Exception {
        String body = """
                {
                  "mysql-inventory": {
                    "status": {
                      "name": "mysql-inventory",
                      "connector": {"state": "RUNNING", "worker_id": "connect:8083"},
                      "tasks": [{"id": 0, "state": "RUNNING", "worker_id": "connect:8083"}],
                      "type": "source"
                    },
                    "info": {
                      "name": "mysql-inventory",
                      "config": {"connector.class": "io.debezium.connector.mysql.MySqlConnector"},
                      "type": "source"
                    }
                  }
                }
                """;

        List<DebeziumRemoteConnectorResponse> connectors = service.parseRemoteConnectors(body);

        assertEquals(1, connectors.size());
        assertEquals("mysql-inventory", connectors.get(0).getName());
        assertEquals("io.debezium.connector.mysql.MySqlConnector", connectors.get(0).getConnectorClass());
        assertEquals("RUNNING", connectors.get(0).getState());
        assertEquals(1, connectors.get(0).getTasks().size());
        assertEquals(0, connectors.get(0).getTasks().get(0).getId());
        assertEquals("RUNNING", connectors.get(0).getTasks().get(0).getState());
    }

    private static DebeziumConnector connector() {
        DebeziumConnector connector = new DebeziumConnector();
        connector.setConnectorName("mysql inventory");
        connector.setConnectUrl("http://connect:8083/");
        return connector;
    }
}
