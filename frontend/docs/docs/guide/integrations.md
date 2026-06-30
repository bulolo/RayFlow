# 流湖组件集成

RayFlow 围绕 Flink、Fluss、Paimon 三类组件设计控制面边界。

## Apache Flink

Flink 集成由 `rayflow-flink-core` 承担，核心目标是通过 Flink REST API 管理作业状态、取消任务、触发 Savepoint，并为后续 SQL/JAR 提交流程提供客户端封装。

## Apache Fluss

Fluss 是实时流数据通道入口。RayFlow 当前提供 Topic 元数据管理能力，适合先建立统一的资源登记和治理视图，再逐步接入 Schema、权限、监控和消费链路。

## Apache Paimon

Paimon Catalog 管理用于连接流式写入和湖仓查询。建议在生产部署中将 Catalog 凭证和对象存储配置交由后端托管，避免在浏览器端暴露敏感信息。

## 集成原则

- 控制面只保存必要元数据和操作记录。
- 集群凭证、数据库口令、对象存储密钥不下发到前端。
- 运行态操作通过服务层封装，便于审计、限流和权限控制。
