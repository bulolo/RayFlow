# REST API

后端基础路径为 `/api`。开发环境中可以通过 Nginx 入口 `http://localhost:8080/api` 或后端直连地址 `http://localhost:3000/api` 访问。

## 认证

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/auth/login` | 登录并获取 JWT。 |
| `GET` | `/users/profile` | 获取当前用户资料。 |

## Flink 作业

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/flink/jobs` | 查询作业列表。 |
| `POST` | `/flink/jobs` | 创建作业记录。 |
| `POST` | `/flink/jobs/{id}/cancel` | 取消指定作业。 |
| `POST` | `/flink/jobs/{id}/savepoints` | 触发 Savepoint 请求。 |

## Flink 运行时

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/flink/runtimes` | 查询运行时列表。 |

## 任务编排 (Scheduler)

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/scheduler/workflows` | 分页查询工作流列表。 |
| `POST` | `/scheduler/workflows` | 创建新工作流。 |
| `PUT` | `/scheduler/workflows/{id}` | 更新工作流（包括 DAG 拓扑定义）。 |
| `DELETE` | `/scheduler/workflows/{id}` | 删除指定工作流。 |
| `POST` | `/scheduler/workflows/{id}/run` | 触发单次工作流物理运行。 |
| `GET` | `/scheduler/workflows/logs` | 分页查询工作流执行审计日志。 |

## 资源中心 (Resource Center)

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/variables` | 查询全局变量列表。 |
| `POST` | `/variables` | 新增/修改全局变量。 |
| `GET` | `/fluss/clusters` | 查询已登记的 Fluss 集群。 |
| `POST` | `/fluss/clusters` | 登记/更新 Fluss 集群连接。 |
| `GET` | `/starrocks/connections` | 查询 StarRocks 连接列表。 |
| `POST` | `/starrocks/connections` | 保存 StarRocks 数据源连接。 |
| `GET` | `/notification/channels` | 查询配置的告警通知渠道。 |
| `POST` | `/notification/channels` | 添加/更新告警通知渠道配置。 |

## 元数据

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/fluss/topics` | 查询 Fluss Topic。 |
| `GET` | `/paimon/catalogs` | 查询 Paimon Catalog。 |
| `GET` | `/users` | 查询用户列表。 |

## OpenAPI

开发环境可访问：

- Swagger UI：`http://localhost:3000/doc.html`
- OpenAPI JSON：`http://localhost:3000/v3/api-docs`

前端 SDK 生成：

```bash
make gen-sdk
```
