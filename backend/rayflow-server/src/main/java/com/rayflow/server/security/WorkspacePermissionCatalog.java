package com.rayflow.server.security;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Stable workspace permission keys exposed to the role management API. */
public final class WorkspacePermissionCatalog {

    public static final String DB_SQL_JOB = "db-sql-job";
    private static final String LEGACY_DB_SQL_JOB_PREFIX = "starrocks-sql-job:";

    public record Action(String key, String label) {
    }

    public record Module(String key, String label, String section, List<Action> actions) {
    }

    private static final String[][] CRUD = {
            {"read", "查看"}, {"create", "创建"}, {"update", "编辑"}, {"delete", "删除"}
    };
    private static final String[][] CONNECTION = {
            {"read", "查看连接与资源"}, {"create", "添加连接"}, {"update", "编辑连接"},
            {"delete", "删除连接"}, {"test", "测试连接"}
    };

    private static final List<Module> MODULES = List.of(
            module("overview", "总览", "总览", actions("read", "查看总览")),
            module("flink-job", "Flink 作业（SQL / JAR）", "开发运维",
                    with(CRUD, "copy", "复制作业", "run", "运行与调试", "stop", "停止与取消",
                            "publish", "发布版本与构建镜像", "savepoint", "保存点与恢复", "transfer", "导入、导出与差异对比")),
            module(DB_SQL_JOB, "DB SQL 作业", "开发运维",
                    with(CRUD, "copy", "复制作业", "run", "运行与调试", "stop", "停止与取消",
                            "publish", "发布版本", "transfer", "导入与导出作业")),
            module("shell-job", "Shell 作业", "开发运维",
                    with(CRUD, "copy", "复制作业", "run", "运行与调试", "stop", "停止与取消",
                            "publish", "发布版本", "transfer", "导入、导出与差异对比")),
            module("scheduler", "工作流", "任务调度",
                    with(CRUD, "copy", "复制工作流", "transfer", "导入与导出工作流", "publish", "发布工作流",
                            "rollback", "回滚并发布历史版本", "schedule", "启停定时调度", "run", "手动执行与重试",
                            "stop", "取消执行")),
            module("flink-runtime", "Flink 运行时", "资源中心",
                    actions("read", "查看运行时与日志", "create", "添加运行时", "update", "编辑运行时",
                            "delete", "删除运行时", "test", "检查运行时", "transfer", "导入与导出运行时配置",
                            "session", "启动与停止 Kubernetes Session", "gateway", "配置、启停与补齐 SQL Gateway")),
            module("jar-resource", "Flink JAR 资源", "资源中心",
                    actions("read", "查看 JAR 资源", "upload", "上传并登记 JAR", "update", "编辑 JAR 信息",
                            "delete", "删除 JAR 资源")),
            module("server", "服务器连接", "资源中心", actions(CONNECTION)),
            module("data-source", "数据源", "资源中心", with(CONNECTION, "query", "预览表数据和集合文档")),
            module("paimon", "Paimon", "资源中心",
                    actions("read", "查看 Catalog、库表与快照", "create", "添加 Catalog", "update", "编辑 Catalog",
                            "delete", "删除 Catalog", "test", "检查 Catalog", "query", "预览表数据",
                            "delete-data", "删除表与空数据库")),
            module("starrocks", "StarRocks", "资源中心",
                    with(CONNECTION, "query", "数据查询", "execute", "执行变更 SQL", "deploy", "管理部署作业及部署、卸载",
                            "transfer", "导入与导出部署作业")),
            module("kafka", "Kafka", "资源中心",
                    actions("read", "查看连接、Topic 与消费者", "create", "添加连接", "update", "编辑连接",
                            "delete", "删除连接", "test", "测试连接", "topic", "创建与删除 Topic",
                            "topic-config", "修改 Topic 配置")),
            module("fluss", "Fluss", "资源中心",
                    with(CONNECTION, "topic", "创建、编辑与删除 Topic")),
            module("debezium", "Debezium CDC", "资源中心",
                    with(CONNECTION, "deploy", "创建、编辑与删除部署作业", "transfer", "导入与导出部署作业",
                            "operate", "部署、卸载、暂停、恢复与重启连接器", "check", "检测源表 CDC 与同步部署状态")),
            module("object-storage", "工作空间文件", "资源中心", actions("read", "浏览、预览与下载文件")),
            module("variable", "环境变量", "开发运维",
                    with(CRUD, "copy", "复制变量")),
            module("member", "成员管理", "配置中心",
                    actions("read", "查看成员", "create", "添加成员", "update", "编辑账号与状态",
                            "password", "重置密码", "delete", "移除成员")),
            module("permission", "角色与权限", "配置中心",
                    actions("read", "查看角色和授权", "role", "管理角色", "grant", "绑定角色权限",
                            "assign", "给成员分配角色")),
            module("defaults", "默认设置", "配置中心", actions("read", "查看", "update", "修改默认参数")),
            module("image-registry", "镜像仓库", "配置中心", actions("read", "查看", "update", "修改", "test", "测试连接")),
            module("model-provider", "模型提供商", "配置中心", actions("read", "查看", "update", "修改", "test", "测试连接")),
            module("alert", "告警渠道", "配置中心", with(CRUD, "test", "测试通知")),
            module("audit-log", "审计日志", "配置中心",
                    actions("read", "查看审计记录与设置", "manage", "启停审计日志及配置保留期")),
            module("plugin", "插件", "配置中心",
                    actions("read", "查看", "manage", "添加、配置与移除", "migrate", "执行 StreamPark 迁移")),
            module("open-api", "开放 API", "配置中心", actions("read", "查看", "manage", "启停接口与管理密钥"))
    );

    private static final Set<String> KEYS = MODULES.stream()
            .flatMap(module -> module.actions().stream())
            .map(Action::key)
            .collect(java.util.stream.Collectors.toUnmodifiableSet());

    private WorkspacePermissionCatalog() {
    }

    public static List<Module> modules() {
        return MODULES;
    }

    public static boolean contains(String key) {
        return KEYS.contains(key);
    }

    public static String canonicalKey(String key) {
        return key.startsWith(LEGACY_DB_SQL_JOB_PREFIX)
                ? DB_SQL_JOB + ":" + key.substring(LEGACY_DB_SQL_JOB_PREFIX.length()) : key;
    }

    public static List<String> allKeys() {
        return MODULES.stream()
                .flatMap(module -> module.actions().stream())
                .map(Action::key)
                .toList();
    }

    public static List<String> orderedKeys(Collection<String> keys) {
        Set<String> selected = new LinkedHashSet<>(keys);
        List<String> ordered = new ArrayList<>();
        for (Module module : MODULES) {
            for (Action action : module.actions()) {
                if (selected.contains(action.key())) {
                    ordered.add(action.key());
                }
            }
        }
        return List.copyOf(ordered);
    }

    private static Module module(String key, String label, String section, String[][] pairs) {
        List<Action> actions = new ArrayList<>(pairs.length);
        for (String[] pair : pairs) {
            actions.add(new Action(key + ":" + pair[0], pair[1]));
        }
        return new Module(key, label, section, List.copyOf(actions));
    }

    private static String[][] actions(String... pairs) {
        return pairs(pairs);
    }

    private static String[][] actions(String[][] pairs) {
        return pairs;
    }

    private static String[][] with(String[][] base, String... additionalPairs) {
        String[][] additional = pairs(additionalPairs);
        String[][] combined = new String[base.length + additional.length][];
        System.arraycopy(base, 0, combined, 0, base.length);
        System.arraycopy(additional, 0, combined, base.length, additional.length);
        return combined;
    }

    private static String[][] pairs(String... values) {
        if (values.length % 2 != 0) {
            throw new IllegalArgumentException("Permission actions must be key/label pairs");
        }
        String[][] pairs = new String[values.length / 2][2];
        for (int index = 0; index < values.length; index += 2) {
            pairs[index / 2][0] = values[index];
            pairs[index / 2][1] = values[index + 1];
        }
        return pairs;
    }
}
