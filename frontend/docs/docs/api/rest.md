# REST API

后端基础路径为 `/api`。开发环境中可以通过 Nginx 入口 `http://localhost:8080/api` 或后端直连地址 `http://localhost:3000/api` 访问。

## 认证

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/auth/login` | 登录并获取 JWT。 |
| `GET` | `/auth/me` | 获取当前用户资料。 |
| `POST` | `/auth/logout` | 退出登录。 |

## Flink 作业

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/flink/jobs` | 查询作业列表。 |
| `GET` | `/flink/jobs/{id}` | 查询作业详情。 |
| `POST` | `/flink/jobs` | 创建作业记录。 |
| `POST` | `/flink/jobs:submit` | 创建并启动作业。 |
| `POST` | `/flink/jobs/{id}:start` | 启动作业。 |
| `PUT` | `/flink/jobs/{id}` | 更新作业。 |
| `POST` | `/flink/jobs/{id}:cancel` | 取消作业。 |
| `POST` | `/flink/jobs/{id}:triggerSavepoint` | 触发 Savepoint。 |
| `DELETE` | `/flink/jobs/{id}` | 删除作业。 |
| `POST` | `/flink/sql:preview` | SQL 查询预览。 |
| `POST` | `/flink/sql:validate` | SQL 校验。 |

## Flink 运行时

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/flink/runtimes` | 查询运行时列表。 |
| `POST` | `/flink/runtimes` | 新增运行时。 |
| `PUT` | `/flink/runtimes/{id}` | 更新运行时。 |
| `POST` | `/flink/runtimes/{id}:check` | 检测运行时连接。 |
| `DELETE` | `/flink/runtimes/{id}` | 删除运行时。 |

## Flink JAR 资源

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/flink/jar-resources` | 查询 JAR 资源。 |
| `POST` | `/flink/jar-resources` | 登记已有 S3 JAR。 |
| `POST` | `/flink/jar-resources/upload` | 上传 JAR 到 Artifact S3。 |
| `PUT` | `/flink/jar-resources/{id}` | 更新 JAR 资源。 |
| `DELETE` | `/flink/jar-resources/{id}` | 删除 JAR 资源。 |

## 任务编排

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/scheduler/workflows` | 分页查询工作流列表。 |
| `GET` | `/scheduler/workflows/{id}` | 查询工作流详情。 |
| `POST` | `/scheduler/workflows` | 创建工作流。 |
| `PUT` | `/scheduler/workflows/{id}` | 更新工作流。 |
| `DELETE` | `/scheduler/workflows/{id}` | 删除工作流。 |
| `GET` | `/scheduler/workflows/{id}/definition` | 查询工作流 DAG 定义。 |
| `PUT` | `/scheduler/workflows/{id}/definition` | 保存工作流 DAG 定义。 |
| `POST` | `/scheduler/workflows/{id}:validate` | 校验工作流。 |
| `POST` | `/scheduler/workflows/{id}:publish` | 发布工作流版本。 |
| `POST` | `/scheduler/workflows/{id}:run` | 触发一次工作流运行。 |
| `GET` | `/scheduler/executions` | 查询执行记录。 |
| `GET` | `/scheduler/executions/{id}/nodes` | 查询执行节点。 |
| `GET` | `/scheduler/executions/{id}/logs` | 查询单次执行日志。 |
| `POST` | `/scheduler/executions/{id}:cancel` | 取消执行。 |

## 资源中心

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/paimon/catalogs` | 查询 Paimon Catalog。 |
| `POST` | `/paimon/catalogs` | 新增 Paimon Catalog。 |
| `POST` | `/paimon/catalogs/{id}:check` | 检测 Paimon 连接。 |
| `GET` | `/fluss/clusters` | 查询 Fluss 集群。 |
| `POST` | `/fluss/clusters` | 新增 Fluss 集群。 |
| `POST` | `/fluss/clusters/{id}:check` | 检测 Fluss 集群。 |
| `GET` | `/fluss/topics` | 查询 Fluss Topic。 |
| `POST` | `/fluss/topics` | 新增 Fluss Topic。 |
| `GET` | `/starrocks/connections` | 查询 StarRocks 连接。 |
| `POST` | `/starrocks/connections` | 新增 StarRocks 连接。 |
| `POST` | `/starrocks/connections/{id}:check` | 检测 StarRocks 连接。 |

## 配置中心

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/variables` | 查询变量。 |
| `POST` | `/variables` | 新增变量。 |
| `PUT` | `/variables/{id}` | 更新变量。 |
| `DELETE` | `/variables/{id}` | 删除变量。 |
| `GET` | `/notification-channels` | 查询通知渠道。 |
| `POST` | `/notification-channels` | 新增通知渠道。 |
| `POST` | `/notification-channels/{id}:test` | 测试通知渠道。 |
| `GET` | `/model-provider` | 查询模型提供商配置。 |
| `PUT` | `/model-provider` | 保存模型提供商配置。 |
| `POST` | `/model-provider/test` | 测试模型提供商配置。 |

## API 文档

开发环境可访问：

- Knife4j UI：`http://localhost:3000/doc.html`
- Swagger UI：`http://localhost:3000/swagger-ui/index.html`
- OpenAPI 3 JSON：`http://localhost:3000/v3/api-docs`

前端 SDK 生成：

```bash
make gen-sdk
```
