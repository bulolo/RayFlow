# 环境变量

RayFlow 应用服务通过 `.env` 文件注入环境变量。开发环境后端配置放在 `backend/.env`，Admin 配置放在 `frontend/admin/.env`；生产环境主要使用 `deploy/.env`，Admin 容器的必要环境变量由 `deploy/docker-compose.yml` 内联配置。`make prod-init` 保留模板或现有配置中的全部凭据，不会自动生成或覆盖密钥。系统内部时间、数据库和 API 序列化默认使用 UTC；`RAYFLOW_TIMEZONE` 用作业务默认时区，主要影响调度工作流默认时区和测试数据初始化。

## 后端

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `RAYFLOW_DB_HOST` | `postgres` | Compose 内部 PostgreSQL 主机名。执行 `make run-backend` 本地直跑后端时会自动覆盖为 `localhost`。 |
| `RAYFLOW_DB_PORT` | `5432` | Compose 内部 PostgreSQL 端口。执行 `make run-backend` 本地直跑后端时会自动覆盖为 `5433`。 |
| `RAYFLOW_DB_NAME` | `rayflow` | 数据库名称。Compose 内置 PostgreSQL 和后端共用该值。 |
| `RAYFLOW_DB_USER` | `rayflow` | 数据库用户名。Compose 内置 PostgreSQL 和后端共用该值。 |
| `RAYFLOW_DB_PASSWORD` | `rayflow123` | 数据库密码。`make prod-init` 保留模板或现有配置值。 |
| `RAYFLOW_REDIS_HOST` | `redis` | Redis 主机名。 |
| `RAYFLOW_REDIS_PORT` | `6379` | Redis 端口。 |
| `RAYFLOW_REDIS_PASSWORD` | 空 | Redis 密码；使用外部 Redis 且启用认证时配置。 |
| `SPRING_PROFILES_ACTIVE` | `dev` | Spring Boot Profile。 |
| `RAYFLOW_ENVIRONMENT` | `development` | 运行环境标识：`local`、`development`、`staging`、`production` 或 `test`。 |
| `RAYFLOW_EDITION` | `community` | 运行版本。支持 `community` 和 `enterprise`；非法值会按社区版处理。 |
| `RAYFLOW_LICENSE_KEY` | 空 | Pulse 签发的 RayFlow license JWT；`enterprise` 模式必填。 |
| `RAYFLOW_TIMEZONE` | `Asia/Shanghai` | 业务默认时区，仅用于调度工作流默认时区和测试数据初始化；不影响数据库、JDBC、JVM 默认时区和 JSON 序列化，这些仍固定为 UTC。 |
| `RAYFLOW_JWT_SECRET` | 无 | JWT 签名密钥。`make prod-init` 保留模板或现有配置值。 |
| `RAYFLOW_SECRET_ENCRYPTION_KEY` | 无 | 敏感配置加密密钥，必须与 JWT 密钥分离。`make prod-init` 保留模板或现有配置值。 |
| `RAYFLOW_SUPER_ADMIN_USERNAME` | 空 | 平台超级管理员用户名。 |
| `RAYFLOW_SUPER_ADMIN_PASSWORD` | `superadmin123` | 平台超级管理员密码。`make prod-init` 保留模板或现有配置值。 |
| `RAYFLOW_DEFAULT_TENANT_ADMIN_USERNAME` | 空 | default 租户管理员用户名。 |
| `RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD` | `admin123` | default 租户管理员密码。`make prod-init` 保留模板或现有配置值。 |
| `RAYFLOW_CORS_ALLOWED_ORIGINS` | 本地开发 Origin | 仅浏览器直接跨域访问后端时使用，多个 Origin 以英文逗号分隔；经 Nginx 同源访问通常无需修改。 |
| `RAYFLOW_SCHEDULER_TRIGGER_FIXED_DELAY_MS` | `30000` | 工作流定时触发器扫描间隔，单位毫秒。仅影响已启用且配置 Cron 的任务调度工作流。 |
| `RAYFLOW_SCHEDULER_HEARTBEAT_INTERVAL_MS` | `5000` | 排队及运行中工作流的独立心跳刷新间隔，应显著小于失联回收阈值。心跳覆盖执行器排队、Flink 提交、状态等待及节点重试等阶段。 |
| `RAYFLOW_SCHEDULER_STALE_EXECUTION_TIMEOUT_MS` | `900000` | 运行实例心跳失联后的回收阈值，最小 15 分钟；与节点配置的运行超时相互独立。 |
| `RAYFLOW_SCHEDULER_INSTANCE_ID` | 容器 `HOSTNAME` | 调度执行器实例标识。多后端实例不得配置成相同固定值。 |

## Artifact S3

Flink JAR 资源和作业依赖统一存储在 S3 兼容对象存储中。

| 变量 | 开发默认值 | 说明 |
| --- | --- | --- |
| `RAYFLOW_ARTIFACT_S3_ENDPOINT` | `http://rustfs:9000` | 后端访问 S3 的 Endpoint。 |
| `RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT` | 自动探测 | 可选。仅当 RayFlow 用 Compose 部署、但 Flink Application 作业跑在外部 K8s 集群，并且 K8s Pod 需要读取同一个内置 RustFS 中的 JAR/依赖时使用；`make dev-init` 和 `make prod-init` 会尝试自动写入当前本机 IP。 |
| `RAYFLOW_ARTIFACT_S3_ACCESS_KEY` | `rustfsadmin` | S3 Access Key。`make prod-init` 保留模板或现有配置值。 |
| `RAYFLOW_ARTIFACT_S3_SECRET_KEY` | `rustfsadmin` | S3 Secret Key。`make prod-init` 保留模板或现有配置值。 |
| `RAYFLOW_ARTIFACT_S3_BUCKET` | `rayflow-artifacts` | JAR 资源 Bucket。 |
| `RAYFLOW_LAKE_S3_BUCKET` | `rayflow-lake` | 流湖测试数据 Bucket。 |
| `RAYFLOW_ARTIFACT_S3_REGION` | `us-east-1` | S3 Region。 |
| `RAYFLOW_ARTIFACT_S3_PATH_STYLE` | `true` | 是否使用 path-style S3 访问方式。 |
RustFS 默认使用官方端口：S3 API 为 `9000`，Console 为 `9001`。生产 Compose
默认仅绑定 `127.0.0.1`，可通过 `RAYFLOW_RUSTFS_API_BIND`、
`RAYFLOW_RUSTFS_CONSOLE_BIND` 以及对应的 `*_PORT` 变量调整。对外开放时应优先
绑定受控内网 IP，并通过防火墙限制访问来源。

`RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT` 的典型场景是“控制面在 Compose，计算作业在 K8s”：后端和 Compose 内置 Flink 可以通过 `http://rustfs:9000` 访问 RustFS，但 K8s Pod 不在 Compose 网络内，不能解析 `rustfs` 这个服务名。此时需要把 RustFS 官方 S3 API 端口 `9000` 通过 NodePort、LoadBalancer、Ingress 或宿主机可达地址暴露给 K8s，再把该地址填到 `RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT`。`make dev-init` 和 `make prod-init` 都会自动探测本机默认网卡 IP，将 Endpoint 写为 `http://<本机IP>:9000`，同时把 `RAYFLOW_RUSTFS_API_BIND` 设置为相同 IP；Console 端口不会自动开放。如果切换网络导致 IP 变化，重新执行相应初始化命令即可刷新。可通过 `AUTO_K8S_S3_ENDPOINT=0` 关闭这两项自动处理。如果 RayFlow、Flink 和 RustFS 都在同一个 Compose 内，或都在同一个 K8s 集群内且使用集群内 Service，就不需要配置该变量。

K8s Application 会在运行时的 checkpoint/savepoint 根目录后追加 `<规范化作业名>-j<RayFlow作业ID>`。Checkpoint 仍由 Flink 自动追加 Flink Job ID，因此既方便在对象存储中按作业查找，也能隔离同一作业的多次执行。作业级 `flinkConfig` 显式路径优先于自动目录。

## Image Build Worker

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `RAYFLOW_WORKER_TASK_RETENTION_HOURS` | `168` | Worker 已完成任务状态在内存和持久化卷中的保留时长。运行中的任务不会被清理。 |
| `RAYFLOW_WORKER_BUILD_CONCURRENCY` | `1` | 同时执行的镜像构建数。提高后会同步增加 CPU、内存和磁盘压力。 |
| `RAYFLOW_WORKER_BUILD_QUEUE_SIZE` | `20` | 运行中与等待中的镜像构建任务总上限。 |
| `RAYFLOW_WORKER_BUILDKIT_MAX_USED_SPACE` | `20gb` | 每次构建结束后执行 BuildKit GC 时保留的最大本地缓存空间。 |
| `RAYFLOW_IMAGE_BUILD_TIMEOUT_SECONDS` | `900` | 后端等待镜像构建任务完成的最长时间。 |
| `RAYFLOW_IMAGE_BUILD_PROXY` | 空 | Worker 执行 Docker Buildx 时使用的 HTTP/HTTPS 代理。 |
| `RAYFLOW_IMAGE_BUILDKIT_IMAGE` | RayFlow 镜像源中的 BuildKit | Worker 启动 Buildx Builder 使用的镜像。内网环境可替换为可信镜像仓库地址。 |
| `RAYFLOW_WORKER_URL` | `http://worker:8090` | 后端调用 Worker 的内部地址，Compose 已内联配置。 |

## Flink

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `RAYFLOW_FLINK_VERSION` | runtime manifest | `make dev-init` / `make prod-init` 从统一 manifest 写入的 Flink 精确版本。 |
| `RAYFLOW_PAIMON_VERSION` | runtime manifest | 从统一 manifest 写入的 Paimon 版本。 |
| `RAYFLOW_FLINK_CDC_VERSION` | runtime manifest | 从统一 manifest 写入的 Flink CDC Maven 版本。 |
| `RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION` | runtime manifest | 从统一 manifest 写入的 Flink Kafka SQL Connector 版本。 |
| `RAYFLOW_MYSQL_DRIVER_VERSION` | runtime manifest | 从统一 manifest 写入的 MySQL JDBC 驱动版本。 |
| `RAYFLOW_FLINK_HADOOP_SHADED_VERSION` | runtime manifest | 从统一 manifest 写入的 Flink shaded Hadoop filesystem 依赖版本。 |
| `RAYFLOW_FLINK_IMAGE` | runtime manifest 对应官方镜像 | 生产 Compose 使用的 Flink 镜像，由初始化命令写入。 |
| `RAYFLOW_FLINK_LIB_DIR` | Compose 默认值 | JAR 下载和后端初始化资源的源目录。开发默认 `./deploy/docker/flink/custom-lib`，生产默认 `./docker/flink/custom-lib`；内置 Flink 会挂载该目录并在容器内生成 `/opt/flink/lib/rayflow` 运行时视图，一般不需要写入 `.env`。 |
| `RAYFLOW_FLINK_REST_PORT` | `8081` | 生产 Compose 暴露 Flink REST 端口。 |
| `RAYFLOW_FLINK_SQL_GATEWAY_PORT` | `8083` | 生产 Compose 暴露 SQL Gateway 端口。 |
| `RAYFLOW_FLINK_REST_BIND` | `127.0.0.1` | 生产 Compose 暴露 Flink REST 的监听地址；需要外部访问时设为 `0.0.0.0` 或内网 IP。 |
| `RAYFLOW_FLINK_SQL_GATEWAY_BIND` | `127.0.0.1` | 生产 Compose 暴露 SQL Gateway 的监听地址；需要外部访问时设为 `0.0.0.0` 或内网 IP。 |
| `RAYFLOW_BUILTIN_FLINK_REST_URL` | `http://flink-jobmanager:8081` | 后端访问内置 Flink REST API 的地址。 |
| `RAYFLOW_BUILTIN_FLINK_SQL_GATEWAY_URL` | `http://flink-sql-gateway:8083` | 后端访问内置 SQL Gateway 的地址。 |
| `RAYFLOW_BUILTIN_FLINK_VERSION` | runtime manifest | 内置运行时 Flink 版本，由初始化命令写入。 |
| `RAYFLOW_BUILTIN_FLINK_IMAGE` | runtime manifest 对应官方镜像 | 内置运行时镜像，由初始化命令写入。 |
| `RAYFLOW_FLINK_REST_CONNECT_TIMEOUT_MS` | `3000` | Flink REST 建连超时。 |
| `RAYFLOW_FLINK_REST_READ_TIMEOUT_MS` | `120000` | Flink REST 常规读取超时。 |
| `RAYFLOW_FLINK_REST_SUBMIT_READ_TIMEOUT_MS` | `300000` | 作业提交读取超时。 |
| `RAYFLOW_FLINK_SQL_RUNNER_JAR` | 自动定位 | SQL Gateway 执行 SQL 时使用的 Runner JAR；仅在自定义运行时布局无法自动定位时覆盖。 |
| `RAYFLOW_FLINK_SQL_GATEWAY_DDL_WAIT_TIMEOUT_MS` | `30000` | SQL Gateway DDL 等待上限。 |
| `RAYFLOW_FLINK_SQL_GATEWAY_DML_WAIT_TIMEOUT_MS` | `60000` | SQL Gateway DML 返回 Job ID 的等待上限。 |
| `RAYFLOW_FLINK_SQL_GATEWAY_MAINTENANCE_WAIT_TIMEOUT_MS` | `1800000` | SQL Gateway 维护操作等待上限。 |
| `RAYFLOW_FLINK_WATCHER_INTERVAL_SECONDS` | `5` | K8s Application 与 Flink REST 作业状态同步周期。 |
| `RAYFLOW_FLINK_K8S_FINISHED_RETENTION_SECONDS` | `300` | K8s Application 正常完成后保留 FlinkDeployment 和诊断现场的秒数。 |
| `RAYFLOW_FLINK_K8S_FAILED_RETENTION_SECONDS` | `300` | K8s Application 失败后保留诊断现场的秒数。生产排障需要更长窗口时应显式调大。 |
| `RAYFLOW_FLINK_K8S_CANCELED_RETENTION_SECONDS` | `60` | K8s Application 取消后保留资源的秒数。 |
| `RAYFLOW_FLINK_K8S_CLEANUP_INITIAL_DELAY_MS` | `15000` | 后端启动后首次扫描终态清理队列前的延迟。 |
| `RAYFLOW_FLINK_K8S_CLEANUP_SCAN_INTERVAL_MS` | `10000` | 终态 K8s 资源清理任务的扫描周期；删除失败会自动重试。 |

终态首先写入作业和执行历史，再进入持久化清理队列。清理器通过数据库原子抢占支持多后端实例，并对 Kubernetes API 临时失败执行指数退避重试。`SUSPENDED` 是可恢复暂停状态，不会进入终态清理队列。

## 预览与资源浏览

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `RAYFLOW_PREVIEW_WAIT_TIMEOUT_MS` | `60000` | SQL 调试预览等待结果的最长时间。 |
| `RAYFLOW_PREVIEW_CALLBACK_BASE_URL` | 空（初始化命令自动探测） | 外部 Standalone TaskManager 回调 RayFlow Preview Collector 的可达地址。 |
| `RAYFLOW_PAIMON_BROWSER_CACHE_TTL_MS` | `10800000` | Paimon 元数据与文件浏览缓存，默认 3 小时。 |
| `RAYFLOW_PAIMON_BROWSER_OPERATION_TIMEOUT_MS` | `30000` | 单次 Paimon 浏览操作超时。 |
| `RAYFLOW_STARROCKS_BROWSER_CACHE_TTL_MS` | `10800000` | StarRocks 元数据浏览缓存，默认 3 小时。 |

## 模型提供商

模型提供商通过配置中心维护，当前只保留 OpenAI 兼容接口方式：

- Base URL，例如 `https://ai-gateway.example.com/v1`。
- API Key。
- 模型名。

## Compose 运行参数

以下变量主要控制宿主机端口、镜像和容器运行方式，不是后端业务配置：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `RAYFLOW_IMAGE_TAG` | Compose 当前默认版本 | Backend、Admin、Worker 的统一生产镜像标签。只建议用于临时覆盖；常规版本由 Compose 和 `make set-version` 维护。 |
| `RAYFLOW_BACKEND_PORT` | `3000` | 开发 Compose 的 Backend 宿主机端口，仅绑定 `127.0.0.1`。 |
| `RAYFLOW_WORKER_PORT` | `8090` | 开发 Compose 的 Worker 宿主机端口，仅绑定 `127.0.0.1`。 |
| `RAYFLOW_REDIS_HOST_PORT` | `6379` | 开发 Compose 的 Redis 宿主机端口，仅绑定 `127.0.0.1`。 |
| `RAYFLOW_RUSTFS_API_PORT` | `9000` | RustFS S3 API 的宿主机端口。 |
| `RAYFLOW_RUSTFS_CONSOLE_PORT` | `9001` | RustFS Console 的宿主机端口。 |
| `RAYFLOW_KUBECONFIG_DIR` | `${HOME}/.kube` | 只读挂载到 Backend 的宿主机 Kubeconfig 目录；应限制文件权限。 |
| `RAYFLOW_BACKEND_JAVA_TOOL_OPTIONS` | `-Xms512m -Xmx1280m ...` | 生产 Backend JVM 内存、Heap Dump 和 OOM 退出参数。调整时同时核对容器内存上限。 |
| `RAYFLOW_LOG_MAX_SIZE` | `20m` | 生产 Compose 与静态站点单个 Docker 日志文件上限。 |
| `RAYFLOW_LOG_MAX_FILE` | `3` | 生产 Compose 与静态站点日志轮转保留文件数。 |

## 前端

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `CI` | `true` | Admin 容器安装和构建时使用的 CI 标识。 |
| `NEXT_PUBLIC_API_BASE_URL` | 空 | Admin 请求 API 的基础路径。为空时走同源反向代理，包括 `/api/health`。 |
| `RAYFLOW_API_PROXY_TARGET` | `http://127.0.0.1:3000` | 仅 Next 服务端使用的同源代理目标。Docker Compose 环境应设为 `http://backend:3000`。 |
| `RAYFLOW_IMAGE_REGISTRY` | RayFlow 默认镜像仓库 | Compose 拉取应用、静态站点和 BuildKit 镜像使用的 Registry Namespace。 |
| `RAYFLOW_NGINX_PORT` | `8080` | 统一控制台入口的宿主机端口。 |
| `RAYFLOW_STATIC_IMAGE_TAG` | Compose 当前默认版本 | 静态站点 Compose 使用的 Docs/Website 镜像标签，由 `make set-version` 同步默认值。 |
| `RAYFLOW_DOCS_PORT` | `8003` | 静态 Docs 站点宿主机端口。 |
| `RAYFLOW_WEBSITE_PORT` | `8004` | 静态 Website 站点宿主机端口。 |
| `RAYFLOW_WEBSITE_ADMIN_URL` | `http://localhost:8080` | Website 构建时注入的 Admin 控制台访问地址。 |
| `RAYFLOW_WEBSITE_DOCS_URL` | `http://localhost:8003` | Website 构建时注入的 Docs 访问地址。 |
| `RAYFLOW_WEBSITE_REPOSITORY_URL` | `https://github.com/bulolo/RayFlow` | Website 构建时注入的源码仓库地址。 |

## SDK 生成

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `OPENAPI_URL` | `http://localhost:3000/v3/api-docs` | `make gen-sdk` 拉取 OpenAPI 的地址。 |
