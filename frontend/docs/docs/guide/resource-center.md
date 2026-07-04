# 资源中心 (Resource Center)

资源中心是 RayFlow 的连接资源与作业依赖管理入口。它负责维护外部系统连接、数据湖 Catalog、Flink 运行时依赖 JAR 等可复用资源，避免在作业代码或服务器目录中硬编码连接信息和依赖路径。

当前资源中心聚焦四类资源：

## Paimon Catalog

用于登记 Apache Paimon Catalog 连接，当前以真实参数管理为主：

- Metastore 类型，例如 `filesystem`。
- Warehouse，例如 `s3://rayflow-lake/paimon`。
- S3 Endpoint、Access Key、Secret Key、Path Style、Region 等对象存储参数。
- 连接检测会检查 S3 访问链路，而不是固定返回成功。

## Fluss 集群

Fluss 在 RayFlow 中按集群资源管理，而不是 Catalog。

- 维护 Fluss 集群名称、Bootstrap Servers、默认库、状态和描述。
- 支持新增、编辑、删除和连接检测。
- 支持在选中集群后管理 Topic。

## StarRocks 连接

用于登记 StarRocks 数据源连接：

- Host、Port、Database、Username、Password。
- 支持新增、编辑、删除和真实连接测试。
- 可作为后续 Flink SQL Sink、维表或数据浏览能力的连接基础。

## Flink 运行时与 JAR 资源

Flink 运行时用于登记可提交作业的 Flink 集群：

- Standalone Session 是当前主要支持模式。
- K8s Application 字段已预留，提交能力尚未开放。
- 运行时版本通过检测机制获取，不要求用户手填状态。

Flink JAR 资源用于管理作业级依赖和 JAR 作业主包：

- 只支持 S3 URI，推荐通过资源中心上传 JAR。
- 上传后记录名称、版本、兼容 Flink 版本、S3 地址、Checksum、状态和描述。
- 版本会尽量从文件名自动推断，例如 `connector-1.2.0.jar` 会推断为 `connector / 1.2.0`。
- SQL REST 作业会通过 Flink REST `classpaths` 加载选中的依赖 JAR。
- SQL Gateway 作业会通过 `ADD JAR 's3://...'` 加载选中的依赖 JAR。
- JAR 作业会选择资源中心 JAR 作为主程序包，RayFlow 从 S3 下载临时文件后再提交到 Flink REST。

## 不在资源中心的内容

- 全局变量在开发作业侧的变量面板维护。
- 告警通知渠道在配置中心维护。
- 模型提供商在配置中心维护，当前只保留 OpenAI 兼容接口方式。

## 隔离级别

资源中心资源按租户隔离。一个租户下配置的连接和 JAR 资源不会被其他租户直接感知或引用。
