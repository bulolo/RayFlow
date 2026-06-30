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

## Flink 集群

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/flink/clusters` | 查询集群列表。 |

## 项目与元数据

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/projects` | 查询项目列表。 |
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
