# 环境变量

RayFlow 开发环境主要由 Docker Compose 注入服务连接配置。

## 后端

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DB_HOST` | `postgres` | PostgreSQL 主机名。 |
| `DB_PORT` | `5432` | PostgreSQL 容器内端口。 |
| `DB_NAME` | `rayflow` | 数据库名称。 |
| `DB_USER` | `rayflow` | 数据库用户名。 |
| `DB_PASSWORD` | `rayflow123` | 数据库密码。 |
| `REDIS_HOST` | `redis` | Redis 主机名。 |
| `REDIS_PORT` | `6379` | Redis 端口。 |
| `SPRING_PROFILES_ACTIVE` | `dev` | Spring Boot Profile。 |
| `RAYFLOW_PREVIEW_CALLBACK_BASE_URL` | 开发环境默认 `http://backend:3000` | `INSERT INTO ... SELECT ...` 查询预览结果回传地址。要求 Flink 运行时侧可访问。 |
| `RAYFLOW_PREVIEW_CALLBACK_TOKEN` | `rayflow-preview-token` | 查询预览内部回传鉴权 Token。 |

## 前端

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | 空 | Admin 请求 API 的基础路径。为空时走同源反向代理，包括 `/api/health`。 |
| `NEXT_PUBLIC_APP_VERSION` | `package.json` 中的 `version` | Admin 顶部展示的前端版本号。 |
| `RAYFLOW_API_PROXY_TARGET` | `http://127.0.0.1:3000` | 仅 Next 服务端使用的同源代理目标。Docker 开发环境应设为 `http://backend:3000`。 |

## SDK 生成

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `OPENAPI_URL` | `http://localhost:3000/v3/api-docs` | `make gen-sdk` 拉取 OpenAPI 的地址。 |
