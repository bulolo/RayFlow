package com.rayflow.server.service;

import com.rayflow.server.model.enums.JobTypeCompatibility;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.model.entity.FlinkCluster;
import com.rayflow.server.model.entity.Job;
import com.rayflow.server.model.enums.JobStatus;
import com.rayflow.server.service.submit.FlinkSqlStatementInspector;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

final class JobDefinitionPolicy {

    private static final Map<String, String> K8S_STRUCTURED_RESOURCE_KEYS = new LinkedHashMap<>();
    private static final Map<String, String> STANDALONE_CONTROLLED_RESOURCE_KEYS = Map.of(
            "pipeline.name", "作业名称",
            "execution.runtime-mode", "运行模式",
            "parallelism.default", "作业并行度",
            "taskmanager.numberOfTaskSlots", "TM Slots（集群级）");

    static {
        K8S_STRUCTURED_RESOURCE_KEYS.put("pipeline.name", "作业名称");
        K8S_STRUCTURED_RESOURCE_KEYS.put("execution.runtime-mode", "运行模式");
        K8S_STRUCTURED_RESOURCE_KEYS.put("kubernetes.jobmanager.cpu.amount", "JM CPU");
        K8S_STRUCTURED_RESOURCE_KEYS.put("kubernetes.taskmanager.cpu.amount", "TM CPU");
        K8S_STRUCTURED_RESOURCE_KEYS.put("jobmanager.memory.process.size", "JM 内存");
        K8S_STRUCTURED_RESOURCE_KEYS.put("taskmanager.memory.process.size", "TM 内存");
        K8S_STRUCTURED_RESOURCE_KEYS.put("taskmanager.numberOfTaskSlots", "TM Slots");
        K8S_STRUCTURED_RESOURCE_KEYS.put("parallelism.default", "作业并行度");
        K8S_STRUCTURED_RESOURCE_KEYS.put("execution.checkpointing.dir", "Checkpoint 目录");
        K8S_STRUCTURED_RESOURCE_KEYS.put("execution.checkpointing.savepoint-dir", "Savepoint 目录");
    }

    private JobDefinitionPolicy() {
    }

    static boolean isStartBlockedStatus(String status) {
        return JobStatus.isStartBlocked(status);
    }

    static Set<String> controlledFlinkConfigKeys(String executionMode) {
        return Set.copyOf(controlledResourceKeys(executionMode).keySet());
    }

    private static Map<String, String> controlledResourceKeys(String executionMode) {
        if ("k8s-application".equalsIgnoreCase(executionMode)) return K8S_STRUCTURED_RESOURCE_KEYS;
        if ("k8s-session".equalsIgnoreCase(executionMode)) {
            Map<String, String> keys = new LinkedHashMap<>(K8S_STRUCTURED_RESOURCE_KEYS);
            // Session jobs can choose their own state directories, but cannot resize the shared cluster.
            keys.remove("execution.checkpointing.dir");
            keys.remove("execution.checkpointing.savepoint-dir");
            return keys;
        }
        return STANDALONE_CONTROLLED_RESOURCE_KEYS;
    }

    static void normalize(Job job) {
        job.setAlertRecipients(JobAlertRecipients.normalize(job.getAlertRecipients()));
        String jobType = StringUtils.hasText(job.getJobType()) ? JobTypeCompatibility.normalizeType(job.getJobType().trim().toUpperCase(java.util.Locale.ROOT)) : "SQL";
        if (!"FLINK_UDF".equals(jobType)) {
            job.setUdfFunctionName(null);
        }
        if ("SHELL".equals(jobType)) {
            if (!StringUtils.hasText(job.getContent())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Shell 脚本不能为空");
            }
            job.setJobType(jobType);
            job.setRuntimeMode(null);
            job.setSubmitType("SSH");
            job.setExecutionMode("remote-shell");
            job.setClusterId(null);
            clearStarRocksDefinition(job);
            job.setMainClass(null);
            job.setArgs(null);
            job.setFlinkConfig(null);
            job.setParallelism(null);
            job.setJobManagerMemory(null);
            job.setJobManagerCpu(null);
            job.setTaskManagerMemory(null);
            job.setTaskManagerCpu(null);
            job.setTaskSlots(null);
            job.setSavepointPath(null);
            job.setApplicationImage(null);
            job.setJarUri(null);
            job.setDependencyRefs(null);
            return;
        }
        if ("FLINK_UDF".equals(jobType)) {
            if (!StringUtils.hasText(job.getUdfFunctionName())
                    || !job.getUdfFunctionName().trim().matches("[A-Za-z_][A-Za-z0-9_]{0,127}")) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                        "SQL 函数名只能包含 1 到 128 位字母、数字和下划线，且不能以数字开头");
            }
            job.setUdfFunctionName(job.getUdfFunctionName().trim());
            job.setJobType(jobType);
            job.setRuntimeMode(null);
            job.setSubmitType(null);
            job.setExecutionMode(null);
            job.setServerConnectionId(null);
            clearStarRocksDefinition(job);
            job.setArgs(null);
            job.setFlinkConfig(null);
            job.setParallelism(null);
            job.setJobManagerMemory(null);
            job.setJobManagerCpu(null);
            job.setTaskManagerMemory(null);
            job.setTaskManagerCpu(null);
            job.setTaskSlots(null);
            job.setSavepointPath(null);
            job.setApplicationImage(null);
            job.setJarUri(null);
            job.setAlertChannelId(null);
            job.setAlertRecipients("");
            job.setAlertRule("FAILED");
            return;
        }
        if ("DB_SQL".equals(jobType)) {
            if (!StringUtils.hasText(job.getContent())) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "StarRocks SQL 不能为空");
            }
            job.setJobType(jobType);
            job.setRuntimeMode(null);
            // The schema requires a submit_type value; identify the actual direct JDBC executor.
            job.setSubmitType("JDBC");
            job.setExecutionMode("db-sql");
            job.setClusterId(null);
            job.setShellWorkingDirectory(null);
            job.setServerConnectionId(null);
            job.setMainClass(null);
            job.setArgs(null);
            job.setFlinkConfig(null);
            job.setParallelism(null);
            job.setJobManagerMemory(null);
            job.setJobManagerCpu(null);
            job.setTaskManagerMemory(null);
            job.setTaskManagerCpu(null);
            job.setTaskSlots(null);
            job.setSavepointPath(null);
            job.setApplicationImage(null);
            job.setJarUri(null);
            job.setDependencyRefs(null);
            return;
        }
        normalizeRuntimeMode(job);
        String executionMode = StringUtils.hasText(job.getExecutionMode())
                ? job.getExecutionMode().trim().toLowerCase()
                : "standalone";
        String submitType = StringUtils.hasText(job.getSubmitType())
                ? job.getSubmitType().trim().toUpperCase()
                : "REST";

        if (!"SQL".equals(jobType) && !"JAR".equals(jobType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的作业类型: " + jobType);
        }
        clearStarRocksDefinition(job);
        if (!"standalone".equals(executionMode) && !"k8s-application".equals(executionMode) && !"k8s-session".equals(executionMode)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "不支持的部署模式: " + executionMode);
        }
        if ("k8s-session".equals(executionMode)) {
            job.setJobManagerMemory(null);
            job.setJobManagerCpu(null);
            job.setTaskManagerMemory(null);
            job.setTaskManagerCpu(null);
            job.setTaskSlots(null);
        }
        if ("k8s-application".equals(executionMode)) {
            if (!"K8S_APPLICATION".equals(submitType)) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Application 只能使用 K8s Operator 提交通道");
            }
            normalizeK8sMemoryQuantity(job);
            KubernetesResourceSpecPolicy.validateMemoryQuantity(job.getJobManagerMemory(), "JM 内存");
            KubernetesResourceSpecPolicy.validateMemoryQuantity(job.getTaskManagerMemory(), "TM 内存");
        } else if ("K8S_APPLICATION".equals(submitType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Session 不能使用 K8s Operator 提交通道");
        } else if ("JAR".equals(jobType) && !"REST".equals(submitType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Session JAR 作业只能使用 REST API 提交通道");
        } else if ("SQL".equals(jobType)
                && !"REST".equals(submitType)
                && !"SQL_GATEWAY".equals(submitType)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Session SQL 作业只能使用 REST API 或 SQL Gateway 提交通道");
        }

        job.setJobType(jobType);
        job.setExecutionMode(executionMode);
        job.setSubmitType(submitType);
        job.setServerConnectionId(null);
        job.setShellWorkingDirectory(null);
    }

    private static void clearStarRocksDefinition(Job job) {
        job.setStarrocksConnectionId(null);
        job.setDataSourceConnectionId(null);
        job.setStarrocksStatementType(null);
        job.setStarrocksResultAssertions(null);
        job.setStarrocksAssertionLogic(null);
    }

    private static void normalizeK8sMemoryQuantity(Job job) {
        if (StringUtils.hasText(job.getJobManagerMemory())) {
            String normalized = KubernetesResourceSpecPolicy.normalizeMemoryQuantity(job.getJobManagerMemory(), "JM 内存");
            if (normalized != null) {
                job.setJobManagerMemory(normalized);
            }
        }
        if (StringUtils.hasText(job.getTaskManagerMemory())) {
            String normalized = KubernetesResourceSpecPolicy.normalizeMemoryQuantity(job.getTaskManagerMemory(), "TM 内存");
            if (normalized != null) {
                job.setTaskManagerMemory(normalized);
            }
        }
    }

    static void validateRuntimeCompatibility(Job job, FlinkCluster cluster) {
        if ("k8s-session".equalsIgnoreCase(job.getExecutionMode()) != FlinkK8sMode.isSession(cluster)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "K8s Session 作业必须选择 Kubernetes Session 运行时，其他模式不能使用此运行时");
        }
        boolean jobUsesK8sApplication = "k8s-application".equalsIgnoreCase(job.getExecutionMode());
        boolean runtimeIsK8sApplication = FlinkK8sMode.isApplication(cluster);
        if (jobUsesK8sApplication != runtimeIsK8sApplication) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), jobUsesK8sApplication
                    ? "K8s Application 必须选择 Kubernetes Application 运行时"
                    : "Standalone Session 不能选择 Kubernetes Application 运行时");
        }
    }

    static void validateResourceConfigOwnership(Job job, ObjectMapper objectMapper) {
        if (!StringUtils.hasText(job.getFlinkConfig())) {
            return;
        }
        try {
            JsonNode config = objectMapper.readTree(job.getFlinkConfig());
            if (config == null || !config.isObject()) {
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "Flink 配置必须是 JSON 对象");
            }
            boolean k8sApplication = "k8s-application".equalsIgnoreCase(job.getExecutionMode());
            Map<String, String> controlledKeys = controlledResourceKeys(job.getExecutionMode());
            Set<String> normalizedConfigKeys = new LinkedHashSet<>();
            config.fieldNames().forEachRemaining(key -> normalizedConfigKeys.add(key.toLowerCase(Locale.ROOT)));
            List<String> duplicates = controlledKeys.entrySet().stream()
                    .filter(entry -> normalizedConfigKeys.contains(entry.getKey().toLowerCase(Locale.ROOT)))
                    .map(entry -> entry.getValue() + "（" + entry.getKey() + "）")
                    .toList();
            if (!duplicates.isEmpty()) {
                String message = "k8s-session".equalsIgnoreCase(job.getExecutionMode())
                        ? "检测到 Kubernetes Session 受控配置：作业名称、运行模式和并行度请使用上方配置；JM/TM 资源与 Slots 请在共享运行时配置中修改: "
                        : k8sApplication
                        ? "检测到 K8s 受控配置，请迁移作业名称、运行模式或运行资源，目录配置请改用运行时目录: "
                        : "检测到 Standalone 受控配置：作业名称、运行模式和并行度请使用作业上方配置，TM Slots 请在运行时集群配置中修改: ";
                throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), message + String.join("、", duplicates));
            }
        } catch (BusinessException exception) {
            throw exception;
        } catch (Exception exception) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "Flink 配置 JSON 解析失败: " + exception.getMessage());
        }
    }

    static String validateSqlRuntimeModeConsistency(Job job) {
        if (!"SQL".equalsIgnoreCase(job.getJobType()) || !StringUtils.hasText(job.getContent())) {
            return null;
        }
        String sqlRuntimeMode = null;
        for (String statement : FlinkSqlStatementInspector.analyze(job.getContent()).statements()) {
            String value = FlinkSqlStatementInspector.setOptionValue(statement, "execution.runtime-mode");
            if (value != null) {
                sqlRuntimeMode = value.trim().toUpperCase(Locale.ROOT);
            }
        }
        if (sqlRuntimeMode == null) {
            return null;
        }
        if (!"BATCH".equals(sqlRuntimeMode) && !"STREAMING".equals(sqlRuntimeMode)) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "SQL SET 的 execution.runtime-mode 值“" + sqlRuntimeMode + "”无效，请修正后再保存");
        }
        String selectedRuntimeMode = "BATCH".equalsIgnoreCase(job.getRuntimeMode()) ? "BATCH" : "STREAMING";
        if (!sqlRuntimeMode.equals(selectedRuntimeMode)) {
            String label = "BATCH".equals(sqlRuntimeMode) ? "批处理" : "流处理";
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(),
                    "SQL SET 为“" + label + "”，请将运行模式同步为“" + label + "”后再保存");
        }
        return sqlRuntimeMode;
    }

    static String applySqlRuntimeMode(String sql, String runtimeMode) {
        if (!StringUtils.hasText(sql)) {
            return sql;
        }
        Job job = new Job();
        job.setJobType("SQL");
        job.setContent(sql);
        job.setRuntimeMode("BATCH".equalsIgnoreCase(runtimeMode) ? "BATCH" : "STREAMING");
        if (validateSqlRuntimeModeConsistency(job) != null) {
            return sql;
        }
        return "SET 'execution.runtime-mode' = '" + job.getRuntimeMode() + "';\n\n" + sql.trim();
    }

    private static void normalizeRuntimeMode(Job job) {
        if (!StringUtils.hasText(job.getRuntimeMode())) {
            job.setRuntimeMode("STREAMING");
            return;
        }
        job.setRuntimeMode("BATCH".equalsIgnoreCase(job.getRuntimeMode()) ? "BATCH" : "STREAMING");
    }

}
