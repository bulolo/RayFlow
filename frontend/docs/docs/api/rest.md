# REST API

后端基础路径为 `/api`。开发环境推荐通过 Nginx 入口访问：

```text
http://localhost:8080/api
```

也可以直连后端：

```text
http://localhost:3000/api
```

## 统一响应

成功响应：

```json
{
  "code": 0,
  "data": {},
  "msg": "success"
}
```

失败响应：

```json
{
  "code": 400,
  "data": null,
  "msg": "错误信息"
}
```

## 分页结构

分页接口的 `data` 始终包含 `list` 和 `pagination`。空结果的 `list` 为 `[]`。

```json
{
  "list": [],
  "pagination": {
    "isPager": 1,
    "page": 1,
    "size": 20,
    "total": 0,
    "pages": 0
  }
}
```

请求参数统一使用：

| 参数 | 说明 |
| --- | --- |
| `isPager` | 是否分页，`1` 分页，`0` 返回完整列表及分页元数据。 |
| `page` | 页码，从 1 开始。 |
| `size` | 每页数量。 |

## 控制台认证与 CSRF

登录成功后，后端同时返回 Bearer Token，并写入 `HttpOnly` 的 `rf_token` Cookie。Admin 默认使用同源 Cookie；外部程序可以使用 `Authorization: Bearer <token>`。Cookie 模式下的非安全方法需要先请求 `/auth/csrf`，并按响应 Cookie/Token 携带 CSRF Header；Bearer 和开放 API 请求不走 Cookie CSRF 流程。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/auth/login` | 登录并获取 JWT。 |
| `GET` | `/auth/me` | 获取当前用户资料。 |
| `POST` | `/auth/password` | 修改当前登录用户密码。 |
| `POST` | `/auth/logout` | 退出登录。 |

除登录、健康检查、公开平台外观和 `/api/open/v1/**` 外，`/api/**` 默认要求登录。业务资源还会继续校验工作空间、角色、权限矩阵和企业许可证。

HTTP `401` 表示登录凭据、会话或开放 API 密钥未通过验证。控制台接口用 `403` 表示权限不足或请求安全校验失败，开放 API 在企业功能未启用时也返回 `403`。Flink 依赖版本线和任务接口用 `409` 表示版本线状态变化、重复创建或已有任务执行等冲突。

## 作业管理

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/jobs` | 查询作业列表。 |
| `GET` | `/jobs/{id}` | 查询作业详情。 |
| `POST` | `/jobs` | 创建作业。 |
| `PUT` | `/jobs/{id}` | 更新作业。 |
| `DELETE` | `/jobs/{id}` | 删除作业。 |
| `POST` | `/jobs/{id}:start` | 启动作业。 |
| `POST` | `/jobs/{id}:cancel` | 取消作业。 |
| `POST` | `/jobs/{id}:trigger-savepoint` | 触发 Savepoint。 |
| `POST` | `/jobs/{id}:publish` | 发布作业版本；K8s Application 会进入镜像构建流程。 |
| `GET` | `/jobs/{id}/versions` | 查询发布版本。 |
| `POST` | `/jobs/{id}/versions/{versionId}:start` | 从指定发布版本启动。 |
| `GET` | `/jobs/{id}/executions` | 查询执行历史。 |
| `GET` | `/jobs/{id}/k8s-diagnostics` | 查询 K8s Application 诊断。 |
| `POST` | `/jobs:export` | 导出当前工作空间作业。 |
| `POST` | `/jobs:validate-import` | 校验导入文档。 |
| `POST` | `/jobs:import` | 导入作业。 |
| `POST` | `/flink/sql:validate` | SQL 校验。 |
| `POST` | `/flink/sql:preview` | SQL 查询预览。 |

## 任务调度

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/scheduler/workflows` | 查询工作流。 |
| `POST` | `/scheduler/workflows` | 创建工作流。 |
| `GET` | `/scheduler/workflows/{id}` | 查询工作流详情。 |
| `PUT` | `/scheduler/workflows/{id}` | 更新工作流。 |
| `DELETE` | `/scheduler/workflows/{id}` | 删除工作流。 |
| `GET` | `/scheduler/workflows/{id}/definition` | 查询 DAG 定义。 |
| `PUT` | `/scheduler/workflows/{id}/definition` | 保存 DAG 定义。 |
| `POST` | `/scheduler/workflows/{id}:run` | 手动运行工作流。 |
| `POST` | `/scheduler/workflows/{id}:validate` | 校验工作流。 |
| `POST` | `/scheduler/workflows/{id}:publish` | 发布版本。 |
| `GET` | `/scheduler/workflows/{id}/versions` | 查询发布版本。 |
| `POST` | `/scheduler/workflows/{id}/versions/{versionId}:rollback` | 将历史快照恢复为当前草稿。 |
| `GET` | `/scheduler/executions` | 查询执行记录。 |
| `GET` | `/scheduler/executions/{id}/nodes` | 查询节点执行。 |
| `GET` | `/scheduler/executions/{id}/logs` | 查询执行日志。 |
| `POST` | `/scheduler/executions/{id}:cancel` | 取消执行。 |

## 服务器连接

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/server-connections` | 查询当前工作空间的 SSH 服务器连接。 |
| `POST` | `/server-connections` | 创建服务器连接，密码或私钥由后端加密保存。 |
| `PUT` | `/server-connections/{id}` | 更新服务器连接。敏感字段留空时保持原值。 |
| `DELETE` | `/server-connections/{id}` | 删除未被当前调度节点引用的服务器连接。 |
| `POST` | `/server-connections/{id}:check` | 检测 SSH 认证与连通性。 |

## Paimon

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/paimon/catalogs` | 查询 Catalog。 |
| `POST` | `/paimon/catalogs` | 新增 Catalog。 |
| `PUT` | `/paimon/catalogs/{id}` | 更新 Catalog。 |
| `DELETE` | `/paimon/catalogs/{id}` | 删除 Catalog。 |
| `POST` | `/paimon/catalogs/{id}:check` | 检测 Catalog。 |
| `GET` | `/paimon/catalogs/{id}/databases` | 查询 Database，支持 `refresh=true`。 |
| `GET` | `/paimon/catalogs/{id}/databases/{database}/tables` | 查询 Table，支持 `refresh=true`。 |
| `GET` | `/paimon/catalogs/{id}/databases/{database}/tables/{table}/definition` | 查询表定义。 |
| `GET` | `/paimon/catalogs/{id}/databases/{database}/tables/{table}/schema` | 查询 Schema。 |
| `GET` | `/paimon/catalogs/{id}/databases/{database}/tables/{table}/snapshots` | 查询快照。 |
| `GET` | `/paimon/catalogs/{id}/databases/{database}/tables/{table}/files` | 浏览表目录。 |
| `GET` | `/paimon/catalogs/{id}/databases/{database}/tables/{table}/files/content` | 查看文件内容。 |
| `GET` | `/paimon/catalogs/{id}/databases/{database}/tables/{table}/preview` | 预览数据。 |

## StarRocks

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/starrocks/connections` | 查询连接。 |
| `POST` | `/starrocks/connections` | 新增连接。 |
| `PUT` | `/starrocks/connections/{id}` | 更新连接。 |
| `DELETE` | `/starrocks/connections/{id}` | 删除连接。 |
| `POST` | `/starrocks/connections/{id}:check` | 检测连接。 |
| `GET` | `/starrocks/connections/{id}/databases` | 查询 Database。 |
| `GET` | `/starrocks/connections/{id}/databases/{database}/objects` | 查询表/视图/物化视图。 |
| `GET` | `/starrocks/connections/{id}/databases/{database}/objects/{object}/definition` | 查询定义。 |
| `GET` | `/starrocks/connections/{id}/databases/{database}/objects/{object}/schema` | 查询 Schema。 |
| `GET` | `/starrocks/connections/{id}/databases/{database}/objects/{object}/partitions` | 查询分区。 |
| `GET` | `/starrocks/connections/{id}/databases/{database}/objects/{object}/preview` | 预览数据。 |

## Flink 运行时与 JAR 资源

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/flink/runtimes` | 查询运行时。 |
| `POST` | `/flink/runtimes` | 新增运行时。 |
| `POST` | `/flink/runtimes/{id}:check` | 检测运行时。 |
| `GET` | `/flink/jar-resources` | 查询 JAR 资源。 |
| `POST` | `/flink/jar-resources` | 登记已有 S3 JAR。 |
| `POST` | `/flink/jar-resources:upload` | 上传 JAR。 |

## Kafka、Fluss 与 Debezium

| 资源 | 主要路径 | 说明 |
| --- | --- | --- |
| Kafka | `/kafka/clusters`、`/kafka/brokers`、`/kafka/topics`、`/kafka/consumers` | 集群连接、Broker、Topic、分区配置和 Consumer。 |
| Fluss | `/fluss/clusters`、`/fluss/topics` | 集群连接、Topic 与统计。 |
| Debezium | `/debezium/connectors`、`/debezium/jobs` | Kafka Connect 连接、远端 Connector 操作、CDC 检查和部署状态。 |
| StarRocks 部署作业 | `/starrocks/deployment-jobs` | 管理、检测、部署、删除和同步部署状态。 |

## 配置中心

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/variables` | 查询变量。 |
| `POST` | `/variables` | 新增变量。 |
| `GET` | `/notification-channels` | 查询通知渠道。 |
| `POST` | `/notification-channels` | 新增通知渠道。 |
| `POST` | `/notification-channels/{id}:test` | 测试通知渠道。 |
| `GET` | `/model-provider` | 查询模型提供商配置。 |
| `PUT` | `/model-provider` | 保存模型提供商配置。 |

配置中心还包含 `/image-registry`、`/system/defaults`、`/open-api/config`、`/plugins`、`/users` 等资源。平台超级管理员接口集中在 `/platform/**`，包括工作空间、系统信息、平台外观、内置运行时、SQL 模板、对象存储和插件目录。

## 工作空间开放 API

开放 API 使用独立的 `X-RayFlow-API-Key`，不使用控制台 JWT：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/open/v1/jobs` | 可用 `jobType` 过滤。 |
| `POST` | `/open/v1/jobs/{jobId}:start` | 启动作业。 |
| `POST` | `/open/v1/jobs/{jobId}:cancel` | 取消作业。 |
| `GET` | `/open/v1/jobs/{jobId}/status` | 查询作业当前状态及运行实例信息。 |
| `POST` | `/open/v1/scheduler/workflows/{workflowId}:start` | 启动已发布的调度任务并返回运行实例。 |
| `POST` | `/open/v1/scheduler/executions/{executionId}:cancel` | 取消调度运行实例。 |
| `GET` | `/open/v1/scheduler/executions/{executionId}/status` | 查询调度运行实例状态。 |

每把有效密钥均可调用当前工作空间的全部开放接口。密钥管理和轮换方式见[插件与开放 API](../guide/plugins-open-api)。

## OpenAPI 与 SDK

开发环境：

- Knife4j UI：`http://localhost:3000/doc.html`
- Swagger UI：`http://localhost:3000/swagger-ui/index.html`
- OpenAPI JSON：`http://localhost:3000/v3/api-docs`

后端接口变更后，从同版本的开发后端生成 Admin SDK。

```bash
make gen-sdk
```

生成器保存 Admin SDK 使用的契约到 `frontend/admin/openapi.json`，生成代码位于 `frontend/admin/src/lib/sdk`。Admin 功能通过 `@/shared/api` 使用生成的操作和类型。成功时 SDK 返回响应包裹中的 `data`，无数据的操作返回 `null`。HTTP 或业务错误以 `ApiError` 抛出，提供 HTTP 状态码 `status`、后端业务码 `code`（响应包含时）和 `message`。`/v3/api-docs` 提供实际 HTTP 响应的 OpenAPI，请联调或编写第三方客户端时使用该定义。

本地可用 `make check-sdk` 离线检查快照与生成代码。这项检查也包含在 `make check-admin` 中。传入后端地址可同时检查后端接口与快照是否一致。

```bash
OPENAPI_URL=http://localhost:3000/v3/api-docs make check-sdk
```

更新接口时，请给新操作设置稳定且唯一的 `operationId`，并提交 OpenAPI 快照和生成代码。
