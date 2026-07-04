# 控制台使用

Admin 控制台面向平台管理员和实时开发人员，提供 RayFlow 的主要操作入口。

## 概览

概览页用于快速查看核心资源状态，包括 Flink 作业、集群、Fluss Topic、Paimon Catalog 和租户资源。

## Flink 作业

作业页用于管理 Flink 任务：

- 查看作业列表、状态、并行度和运行时。
- 创建 SQL 或 JAR 类型作业记录。
- SQL 作业可选择 REST SQL Runner 或 SQL Gateway 提交方式。
- SQL 作业可绑定资源中心中的 JAR 依赖资源。
- JAR 作业通过资源中心/S3 JAR URI 选择主程序包。
- 对运行中的作业发起取消操作。
- 创建 Savepoint 请求并记录快照路径。

## 任务编排 (Scheduler)

任务编排支持基于有向无环图（DAG）的多任务工作流设计、运行监控和审计：

- **工作流设计**：在画布中可视化编辑多任务节点依赖，配置执行顺序、拓扑结构。
- **运行控制与状态机**：支持手动触发运行、重跑、异常自动重试和并行度注入。
- **运行日志审计**：提供“运行日志”审计看板，详细记录每次编排的运行时状态变化与控制台日志输出。

## 资源中心 (Resource Center)

资源中心用于统一管理、隔离和存储外部组件连接与 Flink JAR 资源：

- **Paimon Catalog**：登记 Paimon Catalog、Warehouse 与 S3 访问参数。
- **Fluss 集群**：集中维护 Fluss 集群连接信息，并在选中集群后管理 Topic。
- **StarRocks 连接**：集中维护 StarRocks 数据库的数据源连接凭据。
- **Flink 运行时**：登记 Standalone Flink 运行时，检测 REST 与 SQL Gateway 连接。
- **Flink JAR 资源**：上传或登记 S3 JAR，用于 JAR 作业主包和 SQL 作业依赖。

## 配置中心 (Settings)

配置中心用于维护平台级配置：

- **变量**：定义 `${var_name}` 变量，在 Flink SQL 预览或提交运行时由后端统一解析和替换。
- **通知渠道**：配置 Webhook 等告警渠道。
- **系统时区**：统一控制前端展示时区，后端持久化仍按 UTC。
- **模型提供商**：配置 OpenAI 兼容接口 Base URL、API Key 和模型名。
