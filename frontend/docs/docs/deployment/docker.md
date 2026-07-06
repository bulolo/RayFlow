# Docker 开发环境

开发环境由 `docker-compose.dev.yml` 编排，包含后端、Admin、Docs、Nginx、PostgreSQL、Redis、RustFS 和内置 Flink。

## 启动

```bash
make dev-up
```

该命令会先执行 `make dev-init`，在 `backend/.env` 不存在时从 `backend/.env.example` 生成本地配置。

## 服务拓扑

| 服务 | 容器 | 说明 |
| --- | --- | --- |
| backend | `rayflow_backend_dev` | Spring Boot API，容器内访问 PostgreSQL、Redis、RustFS 和 Flink。 |
| admin | `rayflow_admin_dev` | Next.js 管理后台开发服务。 |
| docs | `rayflow_docs_dev` | VitePress 文档站，监听 `localhost:8003`。 |
| nginx | `rayflow_nginx_dev` | 本地统一入口，监听 `localhost:8080`。 |
| postgres | `rayflow_postgres_dev` | PostgreSQL 16，宿主机端口 `5433`，数据库时区固定 UTC。 |
| redis | `rayflow_redis_dev` | Redis 7，宿主机端口 `6379`。 |
| rustfs | `rayflow_rustfs_dev` | S3 兼容对象存储，API `localhost:9010`，Console `localhost:9011`。 |
| flink | `rayflow_flink_dev` | 内置 Flink 2.2.1，REST `localhost:8081`，SQL Gateway `localhost:8083`。 |

## RustFS / S3

开发环境默认创建两个 Bucket：

- `rayflow-artifacts`：用于 Flink JAR 资源、作业依赖等平台制品。
- `rayflow-lake`：用于 Paimon 本地数据湖测试。

默认凭证：

```text
access key: rustfsadmin
secret key: rustfsadmin
```

后端容器通过 `http://rustfs:9000` 访问 RustFS；宿主机可以通过 `http://localhost:9010` 访问 S3 API。

## 内置 Flink

开发环境内置 Flink 默认镜像为 `flink:2.2.1`，可通过 `FLINK_IMAGE` 覆盖。

需要额外挂到 Flink runtime classpath 的本地 JAR 放在 `deploy/docker/flink/custom-lib`。Compose 会把该目录挂载到容器 `/opt/rayflow/flink-lib`，并在启动 JobManager、TaskManager、SQL Gateway 前复制 `*.jar` 到 `/opt/flink/lib`。

内置 Flink 会启动：

- JobManager
- TaskManager
- SQL Gateway

同时会启用 Flink 的 S3 filesystem 插件，使 SQL Gateway、REST classpaths 和 Paimon S3 Warehouse 可以访问 RustFS。

## 停止和清理

```bash
make dev-down
```

停止容器并保留数据卷。

```bash
make dev-clean
```

清理容器和数据卷，PostgreSQL 与 RustFS 本地数据都会丢失。

## 生产 Compose

`deploy/docker-compose.yml` 是生产部署模板，包含后端、Admin、Nginx、PostgreSQL、Redis、RustFS 和内置 Flink。

生产 Compose 默认也会启动 RustFS，并通过一次性 `rustfs-init` 容器创建 Bucket：

- `rayflow-artifacts`：Flink JAR 资源和作业依赖。
- `rayflow-lake`：Paimon / Lakehouse 示例或后续数据湖路径。

必须显式配置 S3 凭证和核心密钥：

- `RAYFLOW_ARTIFACT_S3_ENDPOINT`
- `RAYFLOW_ARTIFACT_S3_ACCESS_KEY`
- `RAYFLOW_ARTIFACT_S3_SECRET_KEY`
- `RAYFLOW_ARTIFACT_S3_BUCKET`
- `RAYFLOW_ARTIFACT_S3_REGION`
- `DB_PASSWORD`
- `JWT_SECRET`

内置 Flink 会启用 S3 filesystem 插件，并使用同一套 S3 配置，使 JAR 作业、SQL REST `classpaths`、SQL Gateway `ADD JAR` 和 Paimon S3 Warehouse 使用同一个对象存储。

如果生产使用外部 S3/MinIO/RustFS，可以保留环境变量指向外部服务，并按需移除 Compose 内置的 `rustfs` 与 `rustfs-init` 服务；Bucket 需要由运维提前创建。
