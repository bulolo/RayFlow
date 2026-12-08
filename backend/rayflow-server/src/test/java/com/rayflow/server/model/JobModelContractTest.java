package com.rayflow.server.model;

import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.entity.JobExecution;
import com.rayflow.server.model.entity.JobVersion;
import com.rayflow.server.model.request.job.JobRequest;
import com.rayflow.server.model.response.job.JobResponse;
import com.rayflow.server.model.response.job.JobExportDocument;
import com.rayflow.server.model.response.scheduler.SchedulerNodeResponse;
import com.rayflow.server.model.response.job.JobExecutionResponse;
import com.rayflow.server.model.entity.JobComparisonSource;
import com.rayflow.server.model.request.job.JobComparisonSourceRequest;
import com.rayflow.server.model.response.job.JobComparisonResponse;
import com.rayflow.server.model.response.job.JobComparisonSourceResponse;
import io.swagger.v3.core.converter.ModelConverters;
import com.rayflow.server.controller.JobComparisonSourceController;
import com.rayflow.server.security.RequireWorkspacePermission;
import com.rayflow.server.security.WorkspaceRoleDefaults;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.springframework.web.bind.annotation.RequestMapping;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class JobModelContractTest {
    @Test
    void readOnlyRoleCanViewPluginsAndJobComparisonsWithoutMigrationPermissions() {
        var readOnly = WorkspaceRoleDefaults.roles().stream()
                .filter(role -> WorkspaceRoleDefaults.READ_ONLY.equals(role.key()))
                .findFirst().orElseThrow();
        assertTrue(readOnly.permissionKeys().contains("plugin:read"));
        assertTrue(readOnly.permissionKeys().contains("flink-job:read"));
        assertFalse(readOnly.permissionKeys().contains("plugin:manage"));
        assertFalse(readOnly.permissionKeys().contains("plugin:migrate"));
        assertFalse(readOnly.permissionKeys().contains("flink-job:transfer"));
    }

    @Test
    void comparisonControllerPreservesPublishedSdkGroupingAndOperations() throws Exception {
        Class<JobComparisonSourceController> controller = JobComparisonSourceController.class;
        assertEquals("/api/flink/job-comparison-source", controller.getAnnotation(RequestMapping.class).value()[0]);
        assertEquals("flink-job-comparison-source-controller", controller.getAnnotation(Tag.class).name());
        assertEquals("getFlinkJobComparisonSource", controller.getMethod("get").getAnnotation(Operation.class).operationId());
        assertEquals("compareConfiguredFlinkJobSource", controller.getMethod("compare").getAnnotation(Operation.class).operationId());
        assertEquals("flink-job:read", controller.getMethod("compare").getAnnotation(RequireWorkspacePermission.class).value());
        assertEquals("flink-job:transfer", controller.getMethod("importJobs", com.rayflow.server.model.request.job.JobSourceNamesRequest.class)
                .getAnnotation(RequireWorkspacePermission.class).value());
    }

    @Test
    void comparisonRenamingPreservesExistingSchemaAndTableContracts() {
        assertEquals("rf_flink_job_comparison_source", JobComparisonSource.class.getAnnotation(TableName.class).value());
        for (Class<?> type : new Class<?>[]{JobComparisonSourceRequest.class, JobComparisonResponse.class,
                JobComparisonSourceResponse.class}) {
            assertTrue(ModelConverters.getInstance().read(type).containsKey("Flink" + type.getSimpleName()));
        }
    }

    @Test
    void javaRenamingPreservesDatabaseTablesAndPublicSchemaNames() {
        assertEquals("rf_job", Job.class.getAnnotation(TableName.class).value());
        assertEquals("rf_job_execution", JobExecution.class.getAnnotation(TableName.class).value());
        assertEquals("rf_job_version", JobVersion.class.getAnnotation(TableName.class).value());
        for (Class<?> type : new Class<?>[]{JobRequest.class, JobResponse.class, JobExecutionResponse.class}) {
            var schemas = ModelConverters.getInstance().read(type);
            assertTrue(schemas.containsKey(type.getSimpleName()));
            assertFalse(schemas.keySet().stream().anyMatch(name -> name.startsWith("FlinkJob")));
        }
    }

    @Test
    void databaseSqlNamesPreserveLegacyWireAndStorageMappings() throws Exception {
        var mapper = new ObjectMapper();
        String snapshot = """
                {"starrocksStatementType":"QUERY","starrocksResultAssertions":"[]","starrocksAssertionLogic":"OR"}
                """;
        assertEquals("QUERY", mapper.readValue(snapshot, JobRequest.class).getDatabaseSqlStatementType());
        var job = mapper.readValue(snapshot, JobResponse.class);
        assertEquals("[]", job.getDatabaseSqlResultAssertions());
        var portableJob = mapper.readValue(snapshot, JobExportDocument.JobDefinition.class);
        assertEquals("OR", portableJob.getDatabaseSqlAssertionLogic());
        assertEquals("OR", mapper.valueToTree(portableJob).path("starrocksAssertionLogic").asText());

        for (Class<?> type : new Class<?>[]{JobRequest.class, JobResponse.class, JobExportDocument.JobDefinition.class}) {
            var properties = ModelConverters.getInstance().read(type).get(type.getSimpleName()).getProperties();
            assertTrue(properties.keySet().containsAll(java.util.List.of(
                    "starrocksStatementType", "starrocksResultAssertions", "starrocksAssertionLogic")));
            assertFalse(properties.containsKey("databaseSqlStatementType"));
            assertFalse(properties.containsKey("databaseSqlResultAssertions"));
            assertFalse(properties.containsKey("databaseSqlAssertionLogic"));
        }
        var node = new SchedulerNodeResponse();
        node.setDatabaseConnectionName("reporting");
        assertEquals("reporting", mapper.valueToTree(node).path("starrocksConnectionName").asText());
        var jobTable = TableInfoHelper.initTableInfo(
                new MapperBuilderAssistant(new MybatisConfiguration(), "job-naming-contract"), Job.class);
        var select = jobTable.getAllSqlSelect();
        assertTrue(select.contains("starrocks_statement_type AS databaseSqlStatementType"), select);
        assertTrue(select.contains("starrocks_result_assertions AS databaseSqlResultAssertions"), select);
        assertTrue(select.contains("starrocks_assertion_logic AS databaseSqlAssertionLogic"), select);
    }

    @Test
    void platformIdAndFlinkRuntimeIdRemainDistinctJsonFields() {
        JobResponse response = new JobResponse();
        response.setId(42L);
        response.setFlinkJobId("flink-runtime-id");
        var json = new ObjectMapper().valueToTree(response);
        assertEquals(42L, json.path("id").asLong());
        assertEquals("flink-runtime-id", json.path("flinkJobId").asText());
    }
}
