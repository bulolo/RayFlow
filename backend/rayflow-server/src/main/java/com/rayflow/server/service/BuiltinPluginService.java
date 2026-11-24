package com.rayflow.server.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.rayflow.common.exception.BusinessException;
import com.rayflow.common.result.ResultCode;
import com.rayflow.server.mapper.PluginInstallationMapper;
import com.rayflow.server.model.entity.PluginInstallation;
import com.rayflow.server.model.response.system.BuiltinPluginResponse;
import com.rayflow.server.model.response.system.PlatformBuiltinPluginResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class BuiltinPluginService {
    public static final String JOB_DIFFERENCE_COMPARISON = "job-difference-comparison";
    public static final String STREAMPARK_MIGRATION = "streampark-migration";
    public static final String RAYFLOW_MIGRATION = "rayflow-migration";
    public static final String FLINK_SQL_LINEAGE = "flink-sql-lineage";
    public static final String FLINK_MONITORING = "flink-monitoring";

    private static final Map<String, Definition> DEFINITIONS = definitions();

    private final PluginInstallationMapper mapper;
    private final TenantAccessService tenantAccessService;
    private final EditionService editionService;

    public List<PlatformBuiltinPluginResponse> listPlatformCatalog() {
        return DEFINITIONS.values().stream()
                .map(definition -> PlatformBuiltinPluginResponse.builder()
                        .pluginKey(definition.pluginKey())
                        .name(definition.name())
                        .description(definition.description())
                        .pluginType(definition.pluginType())
                        .version(definition.version())
                        .build())
                .toList();
    }

    public List<BuiltinPluginResponse> listWorkspaceCatalog() {
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        Map<String, PluginInstallation> installations = new LinkedHashMap<>();
        mapper.selectList(new LambdaQueryWrapper<PluginInstallation>()
                        .eq(PluginInstallation::getTenantId, tenantId))
                .forEach(value -> installations.put(value.getPluginKey(), value));
        return DEFINITIONS.values().stream()
                .map(definition -> response(definition, installations.get(definition.pluginKey())))
                .toList();
    }

    @Transactional
    public BuiltinPluginResponse install(String pluginKey) {
        Definition definition = requiredDefinition(pluginKey);
        requireLicensed(definition.pluginKey());
        Long tenantId = tenantAccessService.requireCurrentTenantId();
        PluginInstallation installation = find(tenantId, pluginKey);
        if (installation == null) {
            installation = new PluginInstallation();
            installation.setPluginKey(pluginKey);
            installation.setInstalledVersion(definition.version());
            installation.setTenantId(tenantId);
            installation.setCreatedBy(tenantAccessService.requireCurrentUser().getId());
            mapper.insert(installation);
        }
        return response(definition, installation);
    }

    @Transactional
    public void uninstall(String pluginKey) {
        Definition definition = requiredDefinition(pluginKey);
        requireLicensed(definition.pluginKey());
        PluginInstallation installation = find(tenantAccessService.requireCurrentTenantId(), pluginKey);
        if (installation != null) {
            mapper.deleteById(installation.getId());
        }
    }

    public boolean isInstalled(String pluginKey) {
        return find(tenantAccessService.requireCurrentTenantId(), pluginKey) != null;
    }

    public void requireInstalled(String pluginKey) {
        requireLicensed(pluginKey);
        boolean installed = isInstalled(pluginKey);
        if (!installed && JOB_DIFFERENCE_COMPARISON.equals(pluginKey)) {
            installed = isInstalled(RAYFLOW_MIGRATION);
        }
        if (!installed) {
            throw new BusinessException(ResultCode.BAD_REQUEST.getCode(), "请先将“" + requiredDefinition(pluginKey).name() + "”添加到当前工作空间");
        }
    }

    private void requireLicensed(String pluginKey) {
        String feature = switch (pluginKey) {
            case JOB_DIFFERENCE_COMPARISON -> "plugin_job_difference_comparison";
            case STREAMPARK_MIGRATION -> null;
            case RAYFLOW_MIGRATION -> null;
            default -> null;
        };
        if (feature != null) editionService.requireFeature(feature);
    }

    private PluginInstallation find(Long tenantId, String pluginKey) {
        return mapper.selectOne(new LambdaQueryWrapper<PluginInstallation>()
                .eq(PluginInstallation::getTenantId, tenantId)
                .eq(PluginInstallation::getPluginKey, pluginKey)
                .last("LIMIT 1"));
    }

    private static Definition requiredDefinition(String pluginKey) {
        Definition definition = DEFINITIONS.get(pluginKey);
        if (definition == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "内置插件不存在");
        }
        return definition;
    }

    private static BuiltinPluginResponse response(Definition definition, PluginInstallation installation) {
        return BuiltinPluginResponse.builder()
                .pluginKey(definition.pluginKey())
                .name(definition.name())
                .description(definition.description())
                .pluginType(definition.pluginType())
                .version(definition.version())
                .installedVersion(installation == null ? null : installation.getInstalledVersion())
                .configurationHint(definition.configurationHint())
                .entryPath(definition.entryPath())
                .installed(installation != null)
                .build();
    }

    private static Map<String, Definition> definitions() {
        Map<String, Definition> values = new LinkedHashMap<>();
        values.put(JOB_DIFFERENCE_COMPARISON, new Definition(
                JOB_DIFFERENCE_COMPARISON,
                "作业差异对比",
                "对比不同 RayFlow 工作空间的作业 SQL 与配置。",
                "WORKSPACE_APP",
                "1.0.0",
                "配置来源 RayFlow API 后，在作业运维中查看差异。",
                "/development?view=ops&plugin=job-difference-comparison"));
        values.put(STREAMPARK_MIGRATION, new Definition(
                STREAMPARK_MIGRATION,
                "StreamPark 迁移",
                "将 StreamPark 作业、依赖和变量迁入当前工作空间。",
                "WORKSPACE_TOOL",
                "1.0.0",
                "配置 StreamPark 数据库后，预览并迁移作业。",
                null));
        values.put(RAYFLOW_MIGRATION, new Definition(
                RAYFLOW_MIGRATION,
                "RayFlow 作业迁移",
                "从其他 RayFlow 工作空间迁移作业定义。",
                "WORKSPACE_TOOL",
                "1.0.0",
                "配置来源 API 后，选择作业和目标运行时。",
                "/development?view=ops&plugin=rayflow-migration"));
        values.put(FLINK_SQL_LINEAGE, new Definition(
                FLINK_SQL_LINEAGE,
                "数据血缘",
                "查看 Flink SQL、Paimon CDC 与 Debezium 的表级读写关系。",
                "WORKSPACE_APP",
                "1.0.0",
                "生成血缘以更新作业关系。",
                null));
        values.put(FLINK_MONITORING, new Definition(
                FLINK_MONITORING,
                "Flink 作业监控",
                "查看 Flink 资源、吞吐、Checkpoint 与反压指标。",
                "WORKSPACE_APP",
                "1.0.0",
                "配置 Prometheus 地址和命名空间。",
                null));
        return Collections.unmodifiableMap(values);
    }

    private record Definition(String pluginKey, String name, String description, String pluginType,
                              String version, String configurationHint, String entryPath) {
    }
}
