package com.rayflow.server.service;

import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.KafkaCluster;
import com.rayflow.server.model.request.resource.KafkaTopicRequest;
import com.rayflow.server.model.response.resource.KafkaBrokerResponse;
import com.rayflow.server.model.response.resource.KafkaConsumerGroupResponse;
import com.rayflow.server.model.response.resource.KafkaTopicConfigResponse;
import com.rayflow.server.model.response.resource.KafkaTopicPartitionResponse;
import com.rayflow.server.model.response.resource.KafkaTopicResponse;
import com.rayflow.server.model.response.resource.KafkaMessageResponse;
import com.rayflow.server.model.vo.PageRequestParams;
import com.rayflow.server.model.vo.PageResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.CommonClientConfigs;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.AlterConfigOp;
import org.apache.kafka.clients.admin.Config;
import org.apache.kafka.clients.admin.ConfigEntry;
import org.apache.kafka.clients.admin.ConsumerGroupDescription;
import org.apache.kafka.clients.admin.ConsumerGroupListing;
import org.apache.kafka.clients.admin.CreateTopicsResult;
import org.apache.kafka.clients.admin.DescribeTopicsResult;
import org.apache.kafka.clients.admin.ListTopicsOptions;
import org.apache.kafka.clients.admin.ListOffsetsResult;
import org.apache.kafka.clients.admin.LogDirDescription;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.admin.OffsetSpec;
import org.apache.kafka.clients.admin.ReplicaInfo;
import org.apache.kafka.clients.admin.TopicDescription;
import org.apache.kafka.clients.consumer.OffsetAndMetadata;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.TopicPartitionInfo;
import org.apache.kafka.common.Node;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.config.ConfigResource;
import org.apache.kafka.common.config.SaslConfigs;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.concurrent.TimeUnit;
import java.time.Duration;

@Slf4j
@Service
@RequiredArgsConstructor
public class KafkaAdminService {

    private static final int DEFAULT_TIMEOUT_MS = 8000;
    private static final int MIN_PARTITIONS_FOR_SKEW_CALCULATION = 50;

    private final KafkaClusterService kafkaClusterService;

    public boolean checkCluster(Long clusterId) {
        KafkaCluster cluster = kafkaClusterService.getRequired(clusterId);
        boolean ok = false;
        try (AdminClient admin = createAdminClient(cluster)) {
            admin.describeCluster().nodes().get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            ok = true;
            return true;
        } catch (Exception e) {
            log.warn("Failed to connect to Kafka cluster {}", cluster.getClusterName(), e);
            return false;
        } finally {
            kafkaClusterService.updateConnectionStatus(clusterId, ok);
        }
    }

    public PageResponse<KafkaTopicResponse> listTopics(
            Long clusterId,
            PageRequestParams pagination,
            String keyword,
            String cleanupPolicy) {
        KafkaCluster cluster = kafkaClusterService.getRequired(clusterId);
        try (AdminClient admin = createAdminClient(cluster)) {
            Map<String, Boolean> topicNames = admin.listTopics(new ListTopicsOptions().listInternal(true))
                    .namesToListings()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                    .entrySet()
                    .stream()
                    .collect(LinkedHashMap::new, (map, entry) -> map.put(entry.getKey(), entry.getValue().isInternal()), LinkedHashMap::putAll);
            if (topicNames.isEmpty()) {
                kafkaClusterService.updateConnectionStatus(clusterId, true);
                return emptyPage(pagination);
            }
            Map<ConfigResource, Config> configs = admin.describeConfigs(topicNames.keySet().stream()
                            .map(name -> new ConfigResource(ConfigResource.Type.TOPIC, name))
                            .toList())
                    .all()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            String normalizedKeyword = normalize(keyword);
            String normalizedPolicy = normalize(cleanupPolicy);
            List<String> filteredNames = topicNames.keySet().stream()
                    .filter(name -> matchesTopic(name, configs, normalizedKeyword, normalizedPolicy))
                    .sorted()
                    .toList();
            List<String> selectedNames = pageSlice(filteredNames, pagination);
            if (selectedNames.isEmpty()) {
                kafkaClusterService.updateConnectionStatus(clusterId, true);
                return pageResponse(List.of(), pagination, filteredNames.size());
            }
            DescribeTopicsResult describeResult = admin.describeTopics(selectedNames);
            Map<String, TopicDescription> descriptions = describeResult.allTopicNames().get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            Map<String, TopicSegmentStats> topicSegmentStats = loadTopicSegmentStats(admin);
            Map<TopicPartition, PartitionOffsetStats> partitionOffsetStats = loadTopicPartitionOffsets(admin, descriptions);
            kafkaClusterService.updateConnectionStatus(clusterId, true);
            List<KafkaTopicResponse> topics = new ArrayList<>();
            for (Map.Entry<String, TopicDescription> entry : descriptions.entrySet()) {
                String topicName = entry.getKey();
                TopicDescription description = entry.getValue();
                Config config = configs.get(new ConfigResource(ConfigResource.Type.TOPIC, topicName));
                Map<String, String> configMap = toConfigMap(config);
                TopicSegmentStats segmentStats = topicSegmentStats.get(topicName);
                topics.add(KafkaTopicResponse.builder()
                        .topicName(topicName)
                        .partitionCount(description.partitions().size())
                        .replicationFactor(resolveReplicationFactor(description))
                        .outOfSyncReplicaCount(resolveOutOfSyncReplicaCount(description))
                        .segmentSizeBytes(segmentStats == null ? null : segmentStats.segmentSizeBytes)
                        .segmentCount(segmentStats == null ? null : segmentStats.segmentCount)
                        .messageCount(resolveTopicMessageCount(description, partitionOffsetStats))
                        .internal(topicNames.getOrDefault(topicName, false))
                        .cleanupPolicy(configMap.get("cleanup.policy"))
                        .retentionMs(configMap.get("retention.ms"))
                        .configs(configMap)
                        .configEntries(toConfigEntries(config))
                        .partitions(toPartitionResponses(description, partitionOffsetStats))
                        .build());
            }
            topics.sort(Comparator.comparing(KafkaTopicResponse::getTopicName));
            return pageResponse(topics, pagination, filteredNames.size());
        } catch (Exception e) {
            kafkaClusterService.updateConnectionStatus(clusterId, false);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取 Kafka Topic 列表失败：" + rootMessage(e));
        }
    }

    public List<KafkaBrokerResponse> listBrokers(Long clusterId) {
        KafkaCluster cluster = kafkaClusterService.getRequired(clusterId);
        try (AdminClient admin = createAdminClient(cluster)) {
            Node controller = admin.describeCluster().controller().get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            Integer controllerId = controller == null ? null : controller.id();
            List<Node> nodes = admin.describeCluster().nodes().get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                    .stream()
                    .sorted(Comparator.comparing(Node::id))
                    .toList();
            String clusterVersion = loadClusterVersion(admin, controllerId, nodes);
            BrokerStats stats = buildBrokerStats(admin, nodes);
            List<KafkaBrokerResponse> brokers = nodes.stream()
                    .map(node -> {
                        int brokerId = node.id();
                        int leaderCount = stats.leaderCounts.getOrDefault(brokerId, 0);
                        int partitionCount = stats.partitionCounts.getOrDefault(brokerId, 0);
                        return KafkaBrokerResponse.builder()
                                .brokerId(brokerId)
                                .host(node.host())
                                .port(node.port())
                                .rack(node.rack())
                                .controller(controllerId != null && brokerId == controllerId)
                                .diskUsageBytes(stats.diskUsageBytes.get(brokerId))
                                .segmentCount(stats.segmentCounts.getOrDefault(brokerId, partitionCount))
                                .partitionCount(partitionCount)
                                .partitionSkewPercent(calculateSkew(partitionCount, stats.averagePartitionsPerBroker, stats.skewCanBeCalculated))
                                .leaderCount(leaderCount)
                                .leaderSkewPercent(calculateSkew(leaderCount, stats.averageLeadersPerBroker, stats.skewCanBeCalculated))
                                .onlinePartitionCount(stats.onlinePartitionCounts.getOrDefault(brokerId, partitionCount))
                                .clusterBrokerCount(nodes.size())
                                .clusterActiveControllerId(controllerId)
                                .clusterPartitionCount(stats.clusterPartitionCount)
                                .clusterOnlinePartitionCount(stats.clusterOnlinePartitionCount)
                                .clusterUnderReplicatedPartitionCount(stats.clusterUnderReplicatedPartitionCount)
                                .clusterInSyncReplicaCount(stats.clusterInSyncReplicaCount)
                                .clusterOutOfSyncReplicaCount(stats.clusterOutOfSyncReplicaCount)
                                .clusterVersion(clusterVersion)
                                .build();
                    })
                    .toList();
            kafkaClusterService.updateConnectionStatus(clusterId, true);
            return brokers;
        } catch (Exception e) {
            kafkaClusterService.updateConnectionStatus(clusterId, false);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取 Kafka Broker 列表失败：" + rootMessage(e));
        }
    }

    public PageResponse<KafkaConsumerGroupResponse> listConsumerGroups(
            Long clusterId,
            PageRequestParams pagination,
            String keyword) {
        KafkaCluster cluster = kafkaClusterService.getRequired(clusterId);
        try (AdminClient admin = createAdminClient(cluster)) {
            List<String> groupIds = admin.listConsumerGroups()
                    .all()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                    .stream()
                    .map(ConsumerGroupListing::groupId)
                    .sorted()
                    .toList();
            if (groupIds.isEmpty()) {
                kafkaClusterService.updateConnectionStatus(clusterId, true);
                return emptyPage(pagination);
            }
            Map<String, ConsumerGroupDescription> descriptions = admin.describeConsumerGroups(groupIds)
                    .all()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            String normalizedKeyword = normalize(keyword);
            List<String> filteredGroupIds = groupIds.stream()
                    .filter(groupId -> matchesConsumer(groupId, descriptions.get(groupId), normalizedKeyword))
                    .toList();
            List<String> selectedGroupIds = pageSlice(filteredGroupIds, pagination);
            List<KafkaConsumerGroupResponse> groups = new ArrayList<>();
            for (String groupId : selectedGroupIds) {
                ConsumerGroupDescription description = descriptions.get(groupId);
                Map<TopicPartition, OffsetAndMetadata> offsets = loadConsumerGroupOffsets(admin, groupId);
                groups.add(KafkaConsumerGroupResponse.builder()
                        .groupId(groupId)
                        .state(description == null ? null : description.state().toString())
                        .memberCount(description == null ? 0 : description.members().size())
                        .topicCount((int) offsets.keySet().stream().map(TopicPartition::topic).distinct().count())
                        .consumerLag(loadConsumerGroupLag(admin, offsets))
                        .coordinatorId(description == null || description.coordinator() == null ? null : description.coordinator().id())
                        .build());
            }
            kafkaClusterService.updateConnectionStatus(clusterId, true);
            return pageResponse(groups, pagination, filteredGroupIds.size());
        } catch (Exception e) {
            kafkaClusterService.updateConnectionStatus(clusterId, false);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取 Kafka Consumer 列表失败：" + rootMessage(e));
        }
    }

    private boolean matchesTopic(
            String topicName,
            Map<ConfigResource, Config> configs,
            String keyword,
            String cleanupPolicy) {
        Config config = configs.get(new ConfigResource(ConfigResource.Type.TOPIC, topicName));
        Map<String, String> configMap = toConfigMap(config);
        String policy = configMap.get("cleanup.policy");
        if (StringUtils.hasText(cleanupPolicy) && !cleanupPolicy.equalsIgnoreCase(policy)) {
            return false;
        }
        if (!StringUtils.hasText(keyword)) {
            return true;
        }
        return String.join(" ", topicName, String.valueOf(policy), String.valueOf(configMap.get("retention.ms")))
                .toLowerCase()
                .contains(keyword);
    }

    private boolean matchesConsumer(String groupId, ConsumerGroupDescription description, String keyword) {
        if (!StringUtils.hasText(keyword)) {
            return true;
        }
        String state = description == null ? null : description.state().toString();
        Integer coordinatorId = description == null || description.coordinator() == null
                ? null
                : description.coordinator().id();
        return String.join(" ", groupId, String.valueOf(state), String.valueOf(coordinatorId))
                .toLowerCase()
                .contains(keyword);
    }

    private String normalize(String value) {
        return StringUtils.hasText(value) ? value.trim().toLowerCase() : null;
    }

    private <T> List<T> pageSlice(List<T> values, PageRequestParams pagination) {
        if (!pagination.isPaged()) {
            return values;
        }
        long from = Math.min((pagination.page() - 1) * pagination.size(), values.size());
        long to = Math.min(from + pagination.size(), values.size());
        return values.subList(Math.toIntExact(from), Math.toIntExact(to));
    }

    private <T> PageResponse<T> pageResponse(List<T> records, PageRequestParams pagination, long total) {
        return pagination.isPaged()
                ? PageResponse.fromSlice(records, pagination.page(), pagination.size(), total)
                : PageResponse.fromList(records);
    }

    private <T> PageResponse<T> emptyPage(PageRequestParams pagination) {
        return pageResponse(List.of(), pagination, 0);
    }

    public void createTopic(KafkaTopicRequest request) {
        KafkaCluster cluster = kafkaClusterService.getRequired(request.getClusterId());
        try (AdminClient admin = createAdminClient(cluster)) {
            NewTopic topic = new NewTopic(request.getTopicName(), request.getPartitions(), request.getReplicationFactor());
            if (request.getConfigs() != null && !request.getConfigs().isEmpty()) {
                topic.configs(request.getConfigs());
            }
            CreateTopicsResult result = admin.createTopics(List.of(topic));
            result.all().get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            kafkaClusterService.updateConnectionStatus(request.getClusterId(), true);
        } catch (Exception e) {
            kafkaClusterService.updateConnectionStatus(request.getClusterId(), false);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "创建 Kafka Topic 失败：" + rootMessage(e));
        }
    }

    public void deleteTopic(Long clusterId, String topicName) {
        kafkaClusterService.getRequired(clusterId);
        try (AdminClient admin = createAdminClient(kafkaClusterService.getRequired(clusterId))) {
            admin.deleteTopics(List.of(topicName)).all().get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            kafkaClusterService.updateConnectionStatus(clusterId, true);
        } catch (Exception e) {
            kafkaClusterService.updateConnectionStatus(clusterId, false);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "删除 Kafka Topic 失败：" + rootMessage(e));
        }
    }

    public void updateTopicConfigs(Long clusterId, String topicName, Map<String, String> configs) {
        KafkaCluster cluster = kafkaClusterService.getRequired(clusterId);
        if (!StringUtils.hasText(topicName)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Topic 名称不能为空");
        }
        Map<String, String> requested = new LinkedHashMap<>();
        if (configs != null) {
            configs.forEach((name, value) -> {
                if (!StringUtils.hasText(name) || name.length() > 249 || value == null) {
                    throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Topic 配置名称和值不能为空");
                }
                requested.put(name.trim(), value);
            });
        }
        ConfigResource resource = new ConfigResource(ConfigResource.Type.TOPIC, topicName);
        try (AdminClient admin = createAdminClient(cluster)) {
            Config current = admin.describeConfigs(List.of(resource)).all()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS).get(resource);
            if (current == null) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Kafka Topic 不存在");
            }
            List<AlterConfigOp> operations = new ArrayList<>();
            requested.forEach((name, value) -> operations.add(new AlterConfigOp(
                    new ConfigEntry(name, value), AlterConfigOp.OpType.SET)));
            current.entries().stream()
                    .filter(entry -> entry.source() == ConfigEntry.ConfigSource.DYNAMIC_TOPIC_CONFIG)
                    .filter(entry -> !requested.containsKey(entry.name()))
                    .forEach(entry -> operations.add(new AlterConfigOp(
                            new ConfigEntry(entry.name(), entry.value()), AlterConfigOp.OpType.DELETE)));
            if (!operations.isEmpty()) {
                admin.incrementalAlterConfigs(Map.of(resource, operations)).all()
                        .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            }
            kafkaClusterService.updateConnectionStatus(clusterId, true);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            kafkaClusterService.updateConnectionStatus(clusterId, false);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "修改 Kafka Topic 配置失败：" + rootMessage(e));
        }
    }

    public List<KafkaMessageResponse> readMessages(Long clusterId, String topicName, Integer partition, Long offset, String seekType, String query, Integer limit) {
        KafkaCluster cluster = kafkaClusterService.getRequired(clusterId);
        int max = Math.min(Math.max(limit == null ? 100 : limit, 1), 500);
        Properties properties = buildProperties(cluster);
        properties.put(ConsumerConfig.GROUP_ID_CONFIG, "rayflow-preview-" + clusterId + "-" + System.nanoTime());
        properties.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, "false");
        properties.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        properties.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, "org.apache.kafka.common.serialization.StringDeserializer");
        properties.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, "org.apache.kafka.common.serialization.StringDeserializer");
        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(properties)) {
            List<org.apache.kafka.common.TopicPartition> partitions = partition == null
                    ? consumer.partitionsFor(topicName, Duration.ofSeconds(5)).stream().map(info -> new org.apache.kafka.common.TopicPartition(topicName, info.partition())).toList()
                    : List.of(new org.apache.kafka.common.TopicPartition(topicName, partition));
            consumer.assign(partitions);
            if (offset != null) {
                partitions.forEach(item -> consumer.seek(item, offset));
            } else if ("LATEST".equalsIgnoreCase(seekType)) {
                consumer.endOffsets(partitions).forEach((item, end) -> consumer.seek(item, Math.max(0, end - max)));
            } else {
                consumer.seekToBeginning(partitions);
            }
            List<KafkaMessageResponse> result = new ArrayList<>();
            String keyword = query == null ? "" : query.trim().toLowerCase();
            while (result.size() < max) {
                var records = consumer.poll(Duration.ofMillis(500));
                if (records.isEmpty()) break;
                for (ConsumerRecord<String, String> record : records) {
                    String searchable = (String.valueOf(record.key()) + " " + String.valueOf(record.value())).toLowerCase();
                    if (!keyword.isEmpty() && !searchable.contains(keyword)) continue;
                    result.add(KafkaMessageResponse.builder().partition(record.partition()).offset(record.offset()).timestamp(record.timestamp()).key(record.key()).value(record.value()).build());
                    if (result.size() >= max) break;
                }
                if (result.size() >= max) break;
            }
            kafkaClusterService.updateConnectionStatus(clusterId, true);
            return result;
        } catch (Exception e) {
            kafkaClusterService.updateConnectionStatus(clusterId, false);
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "读取 Kafka 消息失败：" + rootMessage(e));
        }
    }

    private AdminClient createAdminClient(KafkaCluster cluster) {
        return AdminClient.create(buildProperties(cluster));
    }

    private Properties buildProperties(KafkaCluster cluster) {
        Properties properties = new Properties();
        properties.put(CommonClientConfigs.BOOTSTRAP_SERVERS_CONFIG, cluster.getBootstrapServers());
        properties.put(CommonClientConfigs.CLIENT_ID_CONFIG, "rayflow-kafka-admin-" + cluster.getId());
        properties.put(CommonClientConfigs.REQUEST_TIMEOUT_MS_CONFIG, DEFAULT_TIMEOUT_MS);
        properties.put(CommonClientConfigs.DEFAULT_API_TIMEOUT_MS_CONFIG, DEFAULT_TIMEOUT_MS);
        properties.put(CommonClientConfigs.SECURITY_PROTOCOL_CONFIG, blankToDefault(cluster.getSecurityProtocol(), "PLAINTEXT"));
        if (requiresSasl(cluster)) {
            properties.put(SaslConfigs.SASL_MECHANISM, blankToDefault(cluster.getSaslMechanism(), "PLAIN"));
            properties.put(SaslConfigs.SASL_JAAS_CONFIG, buildJaasConfig(cluster));
        }
        return properties;
    }

    private boolean requiresSasl(KafkaCluster cluster) {
        String protocol = blankToDefault(cluster.getSecurityProtocol(), "PLAINTEXT").toUpperCase();
        return protocol.startsWith("SASL_");
    }

    private String buildJaasConfig(KafkaCluster cluster) {
        String mechanism = blankToDefault(cluster.getSaslMechanism(), "PLAIN").toUpperCase();
        String loginModule = mechanism.startsWith("SCRAM")
                ? "org.apache.kafka.common.security.scram.ScramLoginModule"
                : "org.apache.kafka.common.security.plain.PlainLoginModule";
        return loginModule + " required username=\"" + escapeJaas(cluster.getUsername()) + "\" password=\"" + escapeJaas(cluster.getPassword()) + "\";";
    }

    private String escapeJaas(String value) {
        return (value == null ? "" : value).replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private String blankToDefault(String value, String defaultValue) {
        return value == null || value.isBlank() ? defaultValue : value.trim();
    }

    private Integer resolveReplicationFactor(TopicDescription description) {
        return description.partitions().stream()
                .findFirst()
                .map(TopicPartitionInfo::replicas)
                .map(List::size)
                .orElse(0);
    }

    private Integer resolveOutOfSyncReplicaCount(TopicDescription description) {
        return description.partitions().stream()
                .mapToInt(partition -> Math.max(0, partition.replicas().size() - partition.isr().size()))
                .sum();
    }

    private Map<String, TopicSegmentStats> loadTopicSegmentStats(AdminClient admin) {
        try {
            List<Integer> brokerIds = admin.describeCluster().nodes().get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                    .stream()
                    .map(Node::id)
                    .toList();
            Map<Integer, Map<String, LogDirDescription>> logDirs = admin.describeLogDirs(brokerIds)
                    .allDescriptions()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            Map<String, TopicSegmentStats> stats = new HashMap<>();
            for (Map<String, LogDirDescription> brokerLogDirs : logDirs.values()) {
                for (LogDirDescription logDir : brokerLogDirs.values()) {
                    if (logDir.error() != null) {
                        continue;
                    }
                    for (Map.Entry<TopicPartition, ReplicaInfo> replicaEntry : logDir.replicaInfos().entrySet()) {
                        TopicSegmentStats topicStats = stats.computeIfAbsent(replicaEntry.getKey().topic(), ignored -> new TopicSegmentStats());
                        topicStats.segmentSizeBytes += replicaEntry.getValue().size();
                        topicStats.segmentCount++;
                    }
                }
            }
            return stats;
        } catch (Exception e) {
            log.debug("Failed to read Kafka topic log dir usage", e);
            return Map.of();
        }
    }

    private BrokerStats buildBrokerStats(AdminClient admin, List<Node> nodes) throws Exception {
        BrokerStats stats = new BrokerStats();
        Map<String, TopicDescription> descriptions = describeAllTopics(admin);
        for (TopicDescription topic : descriptions.values()) {
            for (TopicPartitionInfo partition : topic.partitions()) {
                stats.clusterPartitionCount++;
                if (partition.leader() != null && partition.leader().id() >= 0) {
                    stats.clusterOnlinePartitionCount++;
                    stats.leaderCounts.merge(partition.leader().id(), 1, Integer::sum);
                }
                List<Node> replicas = partition.replicas();
                List<Node> isr = partition.isr();
                stats.clusterInSyncReplicaCount += isr.size();
                stats.clusterOutOfSyncReplicaCount += Math.max(0, replicas.size() - isr.size());
                if (replicas.size() > isr.size()) {
                    stats.clusterUnderReplicatedPartitionCount++;
                }
                for (Node replica : replicas) {
                    stats.partitionCounts.merge(replica.id(), 1, Integer::sum);
                }
                for (Node replica : isr) {
                    stats.onlinePartitionCounts.merge(replica.id(), 1, Integer::sum);
                }
            }
        }
        loadDiskUsage(admin, nodes, stats);
        int nodesWithPartitions = stats.partitionCounts.size();
        int partitionReplications = stats.partitionCounts.values().stream().mapToInt(Integer::intValue).sum();
        stats.averagePartitionsPerBroker = nodesWithPartitions == 0 ? 0D : partitionReplications / (double) nodesWithPartitions;
        int nodesWithLeaders = stats.leaderCounts.size();
        int leaders = stats.leaderCounts.values().stream().mapToInt(Integer::intValue).sum();
        stats.averageLeadersPerBroker = nodesWithLeaders == 0 ? 0D : leaders / (double) nodesWithLeaders;
        stats.skewCanBeCalculated = stats.clusterPartitionCount >= MIN_PARTITIONS_FOR_SKEW_CALCULATION;
        return stats;
    }

    private Map<String, TopicDescription> describeAllTopics(AdminClient admin) throws Exception {
        Map<String, Boolean> topicNames = admin.listTopics(new ListTopicsOptions().listInternal(true))
                .namesToListings()
                .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                .entrySet()
                .stream()
                .collect(LinkedHashMap::new, (map, entry) -> map.put(entry.getKey(), entry.getValue().isInternal()), LinkedHashMap::putAll);
        if (topicNames.isEmpty()) {
            return Map.of();
        }
        return admin.describeTopics(topicNames.keySet())
                .allTopicNames()
                .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
    }

    private Map<TopicPartition, PartitionOffsetStats> loadTopicPartitionOffsets(
            AdminClient admin,
            Map<String, TopicDescription> descriptions
    ) {
        try {
            Map<TopicPartition, OffsetSpec> earliestSpecs = new HashMap<>();
            Map<TopicPartition, OffsetSpec> latestSpecs = new HashMap<>();
            for (TopicDescription description : descriptions.values()) {
                for (TopicPartitionInfo partition : description.partitions()) {
                    if (partition.leader() == null || partition.leader().id() < 0) {
                        continue;
                    }
                    TopicPartition topicPartition = new TopicPartition(description.name(), partition.partition());
                    earliestSpecs.put(topicPartition, OffsetSpec.earliest());
                    latestSpecs.put(topicPartition, OffsetSpec.latest());
                }
            }
            if (latestSpecs.isEmpty()) {
                return Map.of();
            }
            Map<TopicPartition, ListOffsetsResult.ListOffsetsResultInfo> earliestOffsets = admin.listOffsets(earliestSpecs)
                    .all()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            Map<TopicPartition, ListOffsetsResult.ListOffsetsResultInfo> latestOffsets = admin.listOffsets(latestSpecs)
                    .all()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            Map<TopicPartition, PartitionOffsetStats> stats = new HashMap<>();
            for (Map.Entry<TopicPartition, ListOffsetsResult.ListOffsetsResultInfo> entry : latestOffsets.entrySet()) {
                ListOffsetsResult.ListOffsetsResultInfo earliest = earliestOffsets.get(entry.getKey());
                if (earliest == null) {
                    continue;
                }
                stats.put(entry.getKey(), new PartitionOffsetStats(earliest.offset(), entry.getValue().offset()));
            }
            return stats;
        } catch (Exception e) {
            log.debug("Failed to read Kafka topic partition offsets", e);
            return Map.of();
        }
    }

    private Long resolveTopicMessageCount(
            TopicDescription description,
            Map<TopicPartition, PartitionOffsetStats> partitionOffsetStats
    ) {
        long count = 0L;
        boolean hasOffset = false;
        for (TopicPartitionInfo partition : description.partitions()) {
            PartitionOffsetStats offsets = partitionOffsetStats.get(
                    new TopicPartition(description.name(), partition.partition())
            );
            if (offsets != null) {
                count += offsets.messageCount();
                hasOffset = true;
            }
        }
        return hasOffset ? count : null;
    }

    private List<KafkaTopicPartitionResponse> toPartitionResponses(
            TopicDescription description,
            Map<TopicPartition, PartitionOffsetStats> partitionOffsetStats
    ) {
        return description.partitions().stream()
                .sorted(Comparator.comparingInt(TopicPartitionInfo::partition))
                .map(partition -> {
                    PartitionOffsetStats offsets = partitionOffsetStats.get(
                            new TopicPartition(description.name(), partition.partition())
                    );
                    return KafkaTopicPartitionResponse.builder()
                            .partition(partition.partition())
                            .leader(partition.leader() == null || partition.leader().id() < 0
                                    ? null
                                    : partition.leader().id())
                            .replicas(partition.replicas().stream().map(Node::id).toList())
                            .inSyncReplicas(partition.isr().stream().map(Node::id).toList())
                            .earliestOffset(offsets == null ? null : offsets.earliestOffset())
                            .latestOffset(offsets == null ? null : offsets.latestOffset())
                            .messageCount(offsets == null ? null : offsets.messageCount())
                            .build();
                })
                .toList();
    }

    private Map<TopicPartition, OffsetAndMetadata> loadConsumerGroupOffsets(AdminClient admin, String groupId) {
        try {
            return admin.listConsumerGroupOffsets(groupId)
                    .partitionsToOffsetAndMetadata()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
        } catch (Exception e) {
            log.debug("Failed to read Kafka consumer group offsets for {}", groupId, e);
            return Map.of();
        }
    }

    private Long loadConsumerGroupLag(AdminClient admin, Map<TopicPartition, OffsetAndMetadata> offsets) {
        try {
            Map<TopicPartition, OffsetSpec> latestSpecs = new HashMap<>();
            for (Map.Entry<TopicPartition, OffsetAndMetadata> entry : offsets.entrySet()) {
                if (entry.getValue() != null && entry.getValue().offset() >= 0) {
                    latestSpecs.put(entry.getKey(), OffsetSpec.latest());
                }
            }
            if (latestSpecs.isEmpty()) {
                return null;
            }
            Map<TopicPartition, ListOffsetsResult.ListOffsetsResultInfo> latestOffsets = admin.listOffsets(latestSpecs)
                    .all()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            long lag = 0L;
            boolean hasLag = false;
            for (Map.Entry<TopicPartition, ListOffsetsResult.ListOffsetsResultInfo> entry : latestOffsets.entrySet()) {
                OffsetAndMetadata committed = offsets.get(entry.getKey());
                if (committed == null || committed.offset() < 0) {
                    continue;
                }
                lag += Math.max(0L, entry.getValue().offset() - committed.offset());
                hasLag = true;
            }
            return hasLag ? lag : null;
        } catch (Exception e) {
            log.debug("Failed to calculate Kafka consumer group lag", e);
            return null;
        }
    }

    private void loadDiskUsage(AdminClient admin, List<Node> nodes, BrokerStats stats) {
        try {
            Map<Integer, Map<String, LogDirDescription>> logDirs = admin.describeLogDirs(nodes.stream().map(Node::id).toList())
                    .allDescriptions()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            for (Map.Entry<Integer, Map<String, LogDirDescription>> brokerEntry : logDirs.entrySet()) {
                long diskUsageBytes = 0L;
                int segmentCount = 0;
                for (LogDirDescription logDir : brokerEntry.getValue().values()) {
                    if (logDir.error() != null) {
                        continue;
                    }
                    for (ReplicaInfo replicaInfo : logDir.replicaInfos().values()) {
                        diskUsageBytes += replicaInfo.size();
                        segmentCount++;
                    }
                }
                stats.diskUsageBytes.put(brokerEntry.getKey(), diskUsageBytes);
                stats.segmentCounts.put(brokerEntry.getKey(), segmentCount);
            }
        } catch (Exception e) {
            log.debug("Failed to read Kafka broker log dir usage", e);
        }
    }

    private String loadClusterVersion(AdminClient admin, Integer controllerId, List<Node> nodes) {
        Integer targetBrokerId = controllerId != null
                ? controllerId
                : nodes.stream().findFirst().map(Node::id).orElse(null);
        if (targetBrokerId == null) {
            return "1.0-UNKNOWN";
        }
        try {
            ConfigResource resource = new ConfigResource(ConfigResource.Type.BROKER, String.valueOf(targetBrokerId));
            Config config = admin.describeConfigs(List.of(resource))
                    .all()
                    .get(DEFAULT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                    .get(resource);
            if (config == null) {
                return "1.0-UNKNOWN";
            }
            for (ConfigEntry entry : config.entries()) {
                if (entry.name().contains("inter.broker.protocol.version") && entry.value() != null && !entry.value().isBlank()) {
                    return entry.value();
                }
            }
        } catch (Exception e) {
            log.debug("Failed to read Kafka broker protocol version", e);
        }
        return "1.0-UNKNOWN";
    }

    private Double calculateSkew(int value, double average, boolean skewCanBeCalculated) {
        if (average <= 0 || !skewCanBeCalculated) {
            return null;
        }
        return Math.round(((value - average) / average) * 1000D) / 10D;
    }

    private Map<String, String> toConfigMap(Config config) {
        if (config == null) {
            return Map.of();
        }
        Map<String, String> values = new HashMap<>();
        for (ConfigEntry entry : config.entries()) {
            if (!entry.isSensitive()) {
                values.put(entry.name(), entry.value());
            }
        }
        return values;
    }

    private List<KafkaTopicConfigResponse> toConfigEntries(Config config) {
        if (config == null) {
            return List.of();
        }
        return config.entries().stream()
                .filter(entry -> !entry.isSensitive())
                .sorted(Comparator.comparing(ConfigEntry::name))
                .map(entry -> KafkaTopicConfigResponse.builder()
                        .name(entry.name())
                        .value(entry.value())
                        .source(entry.source() == null ? "UNKNOWN" : entry.source().name())
                        .readOnly(entry.isReadOnly())
                        .build())
                .toList();
    }

    private String rootMessage(Exception e) {
        Throwable current = e;
        while (current.getCause() != null) {
            current = current.getCause();
        }
        return current.getMessage() == null ? current.getClass().getSimpleName() : current.getMessage();
    }

    private static class BrokerStats {
        private final Map<Integer, Integer> leaderCounts = new HashMap<>();
        private final Map<Integer, Integer> partitionCounts = new HashMap<>();
        private final Map<Integer, Integer> onlinePartitionCounts = new HashMap<>();
        private final Map<Integer, Long> diskUsageBytes = new HashMap<>();
        private final Map<Integer, Integer> segmentCounts = new HashMap<>();
        private int clusterPartitionCount;
        private int clusterOnlinePartitionCount;
        private int clusterUnderReplicatedPartitionCount;
        private int clusterInSyncReplicaCount;
        private int clusterOutOfSyncReplicaCount;
        private double averagePartitionsPerBroker;
        private double averageLeadersPerBroker;
        private boolean skewCanBeCalculated;
    }

    private static class TopicSegmentStats {
        private long segmentSizeBytes;
        private int segmentCount;
    }

    private record PartitionOffsetStats(long earliestOffset, long latestOffset) {
        private long messageCount() {
            return Math.max(0L, latestOffset - earliestOffset);
        }
    }
}
