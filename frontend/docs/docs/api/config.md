# 环境变量

RayFlow 应用服务通过 `.env` 文件注入环境变量。开发环境后端配置放在 `backend/.env`，Admin 配置放在 `frontend/admin/.env`；生产环境主要使用 `deploy/.env`，Admin 容器的必要环境变量由 `deploy/docker-compose.yml` 内联配置。`make prod-init` 会把模板弱口令替换为随机生产值，不需要初始化后再手工填写才能启动。系统内部时间、数据库和 API 序列化默认使用 UTC；`RAYFLOW_TIMEZONE` 用作业务默认时区，主要影响调度工作流默认时区和测试数据初始化。

## 后端

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `RAYFLOW_DB_HOST` | `postgres` | Compose 内部 PostgreSQL 主机名。执行 `make run-backend` 本地直跑后端时会自动覆盖为 `localhost`。 |
| `RAYFLOW_DB_PORT` | `5432` | Compose 内部 PostgreSQL 端口。执行 `make run-backend` 本地直跑后端时会自动覆盖为 `5433`。 |
| `RAYFLOW_DB_NAME` | `rayflow` | 数据库名称。Compose 内置 PostgreSQL 和后端共用该值。 |
| `RAYFLOW_DB_USER` | `rayflow` | 数据库用户名。Compose 内置 PostgreSQL 和后端共用该值。 |
| `RAYFLOW_DB_PASSWORD` | `rayflow123` | 数据库密码。生产执行 `make prod-init` 时会自动生成随机值。 |
| `RAYFLOW_REDIS_HOST` | `redis` | Redis 主机名。 |
| `RAYFLOW_REDIS_PORT` | `6379` | Redis 端口。 |
| `SPRING_PROFILES_ACTIVE` | `dev` | Spring Boot Profile。 |
| `RAYFLOW_TIMEZONE` | `Asia/Shanghai` | 业务默认时区，仅用于调度工作流默认时区和测试数据初始化；不影响数据库、JDBC、JVM 默认时区和 JSON 序列化，这些仍固定为 UTC。 |
| `RAYFLOW_JWT_SECRET` | 无 | JWT 签名密钥。生产执行 `make prod-init` 时会自动生成随机值。 |
| `RAYFLOW_SECRET_ENCRYPTION_KEY` | 无 | 敏感配置加密密钥，必须与 JWT 密钥分离。生产执行 `make prod-init` 时会自动生成随机值。 |
| `RAYFLOW_SUPER_ADMIN_USERNAME` | 空 | 平台超级管理员用户名。 |
| `RAYFLOW_SUPER_ADMIN_PASSWORD` | `superadmin123` | 平台超级管理员密码。生产执行 `make prod-init` 时会自动生成随机值。 |
| `RAYFLOW_DEFAULT_TENANT_ADMIN_USERNAME` | 空 | default 租户管理员用户名。 |
| `RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD` | `admin123` | default 租户管理员密码。生产执行 `make prod-init` 时会自动生成随机值。 |

## Artifact S3

Flink JAR 资源和作业依赖统一存储在 S3 兼容对象存储中。

| 变量 | 开发默认值 | 说明 |
| --- | --- | --- |
| `RAYFLOW_ARTIFACT_S3_ENDPOINT` | `http://rustfs:9000` | 后端访问 S3 的 Endpoint。 |
| `RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT` | 空 | 可选。仅当 RayFlow 用 Compose 部署、但 Flink Application 作业跑在外部 K8s 集群，并且 K8s Pod 需要读取同一个内置 RustFS 中的 JAR/依赖时配置；开发环境执行 `make dev-init` 会尝试自动写入当前本机 IP。 |
| `RAYFLOW_ARTIFACT_S3_ACCESS_KEY` | `rustfsadmin` | S3 Access Key。生产执行 `make prod-init` 时会自动生成随机值。 |
| `RAYFLOW_ARTIFACT_S3_SECRET_KEY` | `rustfsadmin` | S3 Secret Key。生产执行 `make prod-init` 时会自动生成随机值。 |
| `RAYFLOW_ARTIFACT_S3_BUCKET` | `rayflow-artifacts` | JAR 资源 Bucket。 |
| `RAYFLOW_LAKE_S3_BUCKET` | `rayflow-lake` | 流湖测试数据 Bucket。 |
| `RAYFLOW_ARTIFACT_S3_REGION` | `us-east-1` | S3 Region。 |
| `RAYFLOW_ARTIFACT_S3_PATH_STYLE` | `true` | 是否使用 path-style S3 访问方式。 |
| `RAYFLOW_RUSTFS_API_BIND` | `127.0.0.1` | 生产 Compose 内置 RustFS API 监听地址；需要外部访问时设为 `0.0.0.0` 或内网 IP。 |
| `RAYFLOW_RUSTFS_API_PORT` | `9000` | 生产 Compose 内置 RustFS API 宿主机端口。 |
| `RAYFLOW_RUSTFS_CONSOLE_BIND` | `127.0.0.1` | 生产 Compose 内置 RustFS Console 监听地址；需要外部访问时设为 `0.0.0.0` 或内网 IP。 |
| `RAYFLOW_RUSTFS_CONSOLE_PORT` | `9001` | 生产 Compose 内置 RustFS Console 宿主机端口。 |

`RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT` 的典型场景是“控制面在 Compose，计算作业在 K8s”：后端和 Compose 内置 Flink 可以通过 `http://rustfs:9000` 访问 RustFS，但 K8s Pod 不在 Compose 网络内，不能解析 `rustfs` 这个服务名。此时需要把 RustFS 通过 NodePort、LoadBalancer、Ingress 或宿主机可达地址暴露给 K8s，再把该地址填到 `RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT`。开发环境 `make dev-init` 会自动探测本机默认网卡 IP 并写入 `http://<本机IP>:9010`；如果切换网络导致 IP 变化，重新执行 `make dev-init` 即可刷新。生产环境不会自动写入该变量。如果 RayFlow、Flink 和 RustFS 都在同一个 Compose 内，或都在同一个 K8s 集群内且使用集群内 Service，就不需要配置该变量。

## Flink

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `RAYFLOW_FLINK_VERSION` | `2.2.1` | `make setup-flink-paimon` 使用的 Flink 精确版本。交互式输入 `2.2` 时会解析为该版本线最新 patch。 |
| `RAYFLOW_PAIMON_VERSION` | `1.4.2` | `make setup-flink-paimon` 下载的 Paimon 版本。 |
| `RAYFLOW_PAIMON_FLINK_MINOR` | `2.2` | Paimon Flink 适配包版本线，例如 `paimon-flink-2.2`。一般由 Flink 版本自动推断。 |
| `RAYFLOW_FLINK_CDC_VERSION` | `3.5.0` | Flink CDC Connector 版本。 |
| `RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION` | `5.0.0-2.2` | Flink Kafka SQL Connector 版本。Kafka 这里指 Flink connector 版本，不是 Kafka broker 版本。 |
| `RAYFLOW_MYSQL_DRIVER_VERSION` | `8.0.27` | MySQL JDBC 驱动版本。 |
| `RAYFLOW_FLINK_HADOOP_SHADED_VERSION` | `2.8.3-10.0` | Flink shaded Hadoop filesystem 依赖版本。 |
| `RAYFLOW_FLINK_IMAGE` | `flink:2.2.1` | 开发环境内置 Flink 镜像。 |
| `RAYFLOW_FLINK_LIB_DIR` | Compose 默认值 | 内置 Flink 扩展 JAR 目录。开发默认 `./deploy/docker/flink/custom-lib`，生产默认 `./docker/flink/custom-lib`；一般不需要写入 `.env`。 |
| `RAYFLOW_FLINK_REST_PORT` | `8081` | 生产 Compose 暴露 Flink REST 端口。 |
| `RAYFLOW_FLINK_SQL_GATEWAY_PORT` | `8083` | 生产 Compose 暴露 SQL Gateway 端口。 |
| `RAYFLOW_FLINK_REST_BIND` | `127.0.0.1` | 生产 Compose 暴露 Flink REST 的监听地址；需要外部访问时设为 `0.0.0.0` 或内网 IP。 |
| `RAYFLOW_FLINK_SQL_GATEWAY_BIND` | `127.0.0.1` | 生产 Compose 暴露 SQL Gateway 的监听地址；需要外部访问时设为 `0.0.0.0` 或内网 IP。 |
| `RAYFLOW_BUILTIN_FLINK_RUNTIME_NAME` | `内置` | 系统启动时内置的 Flink 运行时名称。 |
| `RAYFLOW_BUILTIN_FLINK_REST_URL` | `http://flink-jobmanager:8081` | 后端访问内置 Flink REST API 的地址。 |
| `RAYFLOW_BUILTIN_FLINK_SQL_GATEWAY_URL` | `http://flink-sql-gateway:8083` | 后端访问内置 SQL Gateway 的地址。 |
| `RAYFLOW_BUILTIN_FLINK_VERSION` | `2.2.1` | 内置 Flink 运行时版本。 |
| `RAYFLOW_BUILTIN_FLINK_IMAGE` | `flink:2.2.1` | 内置 Flink 运行时镜像。 |

## 模型提供商

模型提供商通过配置中心维护，当前只保留 OpenAI 兼容接口方式：

- Base URL，例如 `https://ai-gateway.example.com/v1`。
- API Key。
- 模型名。

## 前端

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `CI` | `true` | Admin 容器安装和构建时使用的 CI 标识。 |
| `NEXT_PUBLIC_API_BASE_URL` | 空 | Admin 请求 API 的基础路径。为空时走同源反向代理，包括 `/api/health`。 |
| `RAYFLOW_API_PROXY_TARGET` | `http://127.0.0.1:3000` | 仅 Next 服务端使用的同源代理目标。Docker Compose 环境应设为 `http://backend:3000`。 |
| `RAYFLOW_STATIC_IMAGE_TAG` | `1.0.0` | 静态站点 Compose 使用的 Docs/Website 镜像标签。 |
| `RAYFLOW_DOCS_PORT` | `8003` | 静态 Docs 站点宿主机端口。 |
| `RAYFLOW_WEBSITE_PORT` | `8004` | 静态 Website 站点宿主机端口。 |
| `RAYFLOW_WEBSITE_DOCS_URL` | `http://localhost:8003` | Website 构建时注入的 Docs 访问地址。 |

## SDK 生成

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `OPENAPI_URL` | `http://localhost:3000/v3/api-docs` | `make gen-sdk` 拉取 OpenAPI 的地址。 |
