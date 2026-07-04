# 系统架构

RayFlow 采用三层结构：控制台前端、Spring Boot 控制面服务和数据/流计算集成层。

## 分层

```text
frontend/admin       管理控制台
frontend/website     官网入口
frontend/docs        VitePress 文档站
        |
        v
backend/rayflow-server
        |
        +-- PostgreSQL / Redis
        +-- Flink REST API
        +-- Fluss metadata
        +-- Paimon catalog
```

## 后端职责

- 认证与用户资料：登录、JWT 签发、当前用户信息。
- 租户管理：为任务和资源提供逻辑隔离边界。
- Flink 运行时：登记运行时连接信息和运行状态。
- Flink 作业：管理作业元数据、提交扩展点、取消和 Savepoint 请求。
- Fluss Topic：提供实时流通道元数据管理入口。
- Paimon Catalog：提供数据湖 Catalog 管理入口。

## 前端职责

Admin 使用 Next.js App Router 构建，按 Overview、Jobs、Fluss、Paimon 等页面组织工作流。接口层由 Orval 基于 OpenAPI 自动生成，配合自定义 fetch/axios 拦截器统一处理鉴权和错误。

## 数据存储

PostgreSQL 保存业务元数据，Redis 作为缓存和后续运行态协作能力的扩展基础。Flink、Fluss、Paimon 相关操作通过服务层隔离，避免前端直接接触集群凭证。
