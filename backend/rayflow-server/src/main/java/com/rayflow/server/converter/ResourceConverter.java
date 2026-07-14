package com.rayflow.server.converter;

import com.rayflow.server.model.entity.FlinkJarResource;
import com.rayflow.server.model.entity.FlinkJobTemplate;
import com.rayflow.server.model.entity.FlussCluster;
import com.rayflow.server.model.entity.FlussTopic;
import com.rayflow.server.model.entity.PaimonCatalog;
import com.rayflow.server.model.entity.StarRocksConnection;
import com.rayflow.server.model.request.resource.FlinkJarResourceRequest;
import com.rayflow.server.model.request.resource.FlinkJobTemplateRequest;
import com.rayflow.server.model.request.resource.FlussClusterRequest;
import com.rayflow.server.model.request.resource.FlussTopicRequest;
import com.rayflow.server.model.request.resource.PaimonCatalogRequest;
import com.rayflow.server.model.request.resource.StarRocksConnectionRequest;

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
        resource.setLoadTarget(request.getLoadTarget());
        resource.setPluginDirectory(request.getPluginDirectory());
        return resource;
    }

    public static FlinkJobTemplate toEntity(FlinkJobTemplateRequest request) {
        FlinkJobTemplate template = new FlinkJobTemplate();
        template.setTemplateName(request.getTemplateName());
        template.setTemplateCategory(request.getTemplateCategory());
        template.setDescription(request.getDescription());
        template.setJobTags(request.getJobTags());
        template.setContent(request.getContent());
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
        connection.setStatus(request.getStatus());
        connection.setDescription(request.getDescription());
        return connection;
    }
}
