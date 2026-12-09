package com.rayflow.server.converter;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;

import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.JobTemplate;
import com.rayflow.server.model.entity.FlussCluster;
import com.rayflow.server.model.entity.FlussTopic;
import com.rayflow.server.model.entity.KafkaCluster;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.entity.StarRocksDeploymentJob;
import com.rayflow.server.model.entity.DebeziumConnector;
import com.rayflow.server.model.entity.DebeziumCdcJob;
import com.rayflow.server.model.request.resource.DebeziumCdcJobRequest;
import com.rayflow.server.model.request.resource.DebeziumConnectorRequest;
import com.rayflow.server.model.request.resource.FlinkJarResourceRequest;
import com.rayflow.server.model.request.resource.JobTemplateRequest;
import com.rayflow.server.model.request.resource.FlussClusterRequest;
import com.rayflow.server.model.request.resource.FlussTopicRequest;
import com.rayflow.server.model.request.resource.KafkaClusterRequest;
import com.rayflow.server.model.request.resource.PaimonCatalogRequest;
import com.rayflow.server.model.request.resource.StarRocksConnectionRequest;
import com.rayflow.server.model.request.resource.StarRocksDeploymentJobRequest;

public final class ResourceConverter {

    private ResourceConverter() {
    }

    public static FlinkJarResource toEntity(FlinkJarResourceRequest request) {
        FlinkJarResource resource = new FlinkJarResource();
        resource.setResourceName(request.getResourceName());
        resource.setResourceVersion(request.getResourceVersion());
        resource.setCompatibleFlinkVersion(request.getCompatibleFlinkVersion());
        resource.setStorageUri(request.getStorageUri());
        resource.setChecksum(request.getChecksum());
        resource.setStatus(request.getStatus());
        resource.setPurpose(request.getPurpose());
        resource.setLoadTarget(request.getLoadTarget());
        resource.setPluginDirectory(request.getPluginDirectory());
        return resource;
    }

    public static DebeziumConnector toEntity(DebeziumConnectorRequest request) {
        DebeziumConnector connector = new DebeziumConnector();
        connector.setConnectorName(request.getConnectorName());
        connector.setConnectUrl(request.getConnectUrl());
        connector.setOffsetStorageTopic(request.getOffsetStorageTopic());
        connector.setStatus(request.getStatus());
        connector.setDescription(request.getDescription());
        return connector;
    }

    public static DebeziumCdcJob toEntity(DebeziumCdcJobRequest request) {
        DebeziumCdcJob job = new DebeziumCdcJob();
        job.setJobName(request.getJobName());
        job.setConnectorClass(request.getConnectorClass());
        job.setConfig(request.getConfig());
        job.setStatus(request.getStatus());
        job.setDescription(request.getDescription());
        return job;
    }

    public static JobTemplate toEntity(JobTemplateRequest request) {
        JobTemplate template = new JobTemplate();
        template.setJobType(request.getJobType());
        template.setTemplateName(request.getTemplateName());
        template.setTemplateCategory(request.getTemplateCategory());
        template.setDescription(request.getDescription());
        template.setJobTags(request.getJobTags());
        template.setContent(request.getContent());
        template.setMainClass(request.getMainClass());
        template.setUdfFunctionName(request.getUdfFunctionName());
        template.setSortOrder(request.getSortOrder());
        template.setStatus(request.getStatus());
        return template;
    }

    public static FlussCluster toEntity(FlussClusterRequest request) {
        FlussCluster cluster = new FlussCluster();
        cluster.setClusterName(request.getClusterName());
        cluster.setBootstrapServers(request.getBootstrapServers());
        cluster.setDefaultDatabase(request.getDefaultDatabase());
        cluster.setStatus(request.getStatus());
        cluster.setDescription(request.getDescription());
        return cluster;
    }

    public static FlussTopic toEntity(FlussTopicRequest request) {
        FlussTopic topic = new FlussTopic();
        topic.setClusterId(request.getClusterId());
        topic.setTopicName(request.getTopicName());
        topic.setNamespaceName(request.getNamespaceName());
        topic.setBucketCount(request.getBucketCount());
        topic.setReplicationFactor(request.getReplicationFactor());
        topic.setStatus(request.getStatus());
        topic.setDescription(request.getDescription());
        return topic;
    }

    public static KafkaCluster toEntity(KafkaClusterRequest request) {
        KafkaCluster cluster = new KafkaCluster();
        cluster.setClusterName(request.getClusterName());
        cluster.setBootstrapServers(request.getBootstrapServers());
        cluster.setSecurityProtocol(request.getSecurityProtocol());
        cluster.setSaslMechanism(request.getSaslMechanism());
        cluster.setUsername(request.getUsername());
        cluster.setPassword(request.getPassword());
        cluster.setStatus(request.getStatus());
        cluster.setDescription(request.getDescription());
        return cluster;
    }

    public static PaimonCatalog toEntity(PaimonCatalogRequest request) {
        PaimonCatalog catalog = new PaimonCatalog();
        catalog.setCatalogName(request.getCatalogName());
        catalog.setWarehouse(request.getWarehouse());
        catalog.setMetastoreType(request.getMetastoreType());
        catalog.setOptions(request.getOptions());
        catalog.setStatus(request.getStatus());
        catalog.setDescription(request.getDescription());
        return catalog;
    }

    public static StarRocksConnection toEntity(StarRocksConnectionRequest request) {
        StarRocksConnection connection = new StarRocksConnection();
        connection.setConnectionName(request.getConnectionName());
        connection.setFeAddress(request.getFeAddress());
        connection.setQueryPort(request.getQueryPort());
        connection.setUsername(request.getUsername());
        connection.setPassword(request.getPassword());
        connection.setDefaultDatabase(request.getDefaultDatabase());
        connection.setDatabaseSqlAllowedOperations(request.getDatabaseSqlAllowedOperations() == null ? null
                : normalizeDatabaseSqlOperations(request.getDatabaseSqlAllowedOperations()));
        connection.setStatus(request.getStatus());
        connection.setDescription(request.getDescription());
        return connection;
    }

    private static String normalizeDatabaseSqlOperations(java.util.List<String> requested) {
        if (requested == null) return "QUERY";
        java.util.Set<String> allowed = java.util.Set.of("QUERY", "COMMAND");
        java.util.Set<String> normalized = requested.stream().filter(java.util.Objects::nonNull)
                .map(value -> value.trim().toUpperCase(java.util.Locale.ROOT)).filter(value -> !value.isBlank())
                .collect(java.util.stream.Collectors.toSet());
        if (!allowed.containsAll(normalized)) throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks DB SQL 操作权限配置无效");
        return java.util.List.of("QUERY", "COMMAND").stream().filter(normalized::contains).collect(java.util.stream.Collectors.joining(","));
    }

    public static StarRocksDeploymentJob toEntity(StarRocksDeploymentJobRequest request) {
        StarRocksDeploymentJob job = new StarRocksDeploymentJob();
        job.setJobName(request.getJobName());
        job.setGroupName(request.getGroupName());
        job.setSortOrder(request.getSortOrder());
        job.setObjectType(request.getObjectType());
        job.setDatabaseName(request.getDatabaseName());
        job.setSqlContent(request.getSqlContent());
        job.setStatus(request.getStatus());
        job.setDescription(request.getDescription());
        return job;
    }
}
