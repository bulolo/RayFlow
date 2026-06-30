# 项目简介

RayFlow 是一个面向实时流处理与流式数据湖的统一任务发布编排平台。它将 Flink 作业、Fluss 流通道、Paimon 数据湖 Catalog、项目资源和用户认证收口到同一个控制面，降低团队直接操作集群和数据源的复杂度。

## 适用场景

- Flink SQL 与 JAR 作业的提交、状态查看、取消和 Savepoint 管理。
- Fluss Topic 的集中登记、查看与后续治理。
- Paimon Catalog 的统一挂载与数据湖入口管理。
- 多项目团队对实时任务、流通道和湖仓资源的协作管理。
- 基于 OpenAPI/Orval 的前端强类型 SDK 调用。

## 当前模块

| 模块 | 说明 |
| --- | --- |
| `backend/rayflow-server` | Spring Boot API 服务，提供认证、项目、集群、作业、Fluss、Paimon 等接口。 |
| `backend/rayflow-common` | 公共结果模型与异常定义。 |
| `backend/rayflow-flink-core` | Flink REST API 客户端与集成扩展点。 |
| `frontend/admin` | 管理后台，面向日常作业和元数据管理。 |
| `frontend/website` | 官网展示站。 |
| `frontend/docs` | 本文档站点。 |
