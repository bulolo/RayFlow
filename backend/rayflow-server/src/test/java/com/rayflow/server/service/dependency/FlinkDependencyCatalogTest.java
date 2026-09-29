package com.rayflow.server.service.dependency;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class FlinkDependencyCatalogTest {
    @Test void storesAdministratorDefinedVersionLineAndNewComponent() {
        var db = mock(JdbcTemplate.class);
        var catalog = new FlinkDependencyCatalog(db, new ObjectMapper());
        var component = new FlinkDependencyCatalog.Artifact("flink-connector-jdbc", "JDBC", "org.apache.flink", "4.0.0", "FLINK_LIB", "JDBC");
        var profile = new FlinkDependencyCatalog.Profile("flink-2.4.x", "2.4.x", "2.4.0", "Flink 2.4.x", true, "", List.of(component));
        assertEquals(profile, catalog.save(profile));
        verify(db).update(contains("INSERT INTO rf_flink_dependency_profile"), eq("flink-2.4.x"), contains("org.apache.flink"));
    }

    @Test void rejectsTraversalCoordinatesAndMinimumFromAnotherLine() {
        var invalid = new FlinkDependencyCatalog.Artifact("../bad", "bad", "org.apache.flink", "4.0.0", "FLINK_LIB", "");
        assertThrows(BusinessException.class, () -> FlinkDependencyCatalog.validate(new FlinkDependencyCatalog.Profile("flink-2.4.x", "2.4.x", "2.4.0", "Flink 2.4.x", true, "", List.of(invalid))));
        assertThrows(BusinessException.class, () -> FlinkDependencyCatalog.validate(new FlinkDependencyCatalog.Profile("flink-2.4.x", "2.4.x", "2.3.0", "Flink 2.4.x", true, "", List.of())));
        assertFalse(FlinkDependencyCatalog.validVersion("1..0"));
    }
}
