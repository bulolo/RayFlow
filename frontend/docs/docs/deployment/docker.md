# Docker 开发与部署

RayFlow 提供开发 Compose 和生产 Compose 两套入口。

| 文件 | 用途 |
| --- | --- |
| `docker-compose.dev.yml` | 本地开发环境。默认启动 backend、worker、admin、docs、nginx、postgres、redis、rustfs、flink。 |
| `deploy/docker-compose.yml` | 生产部署模板。 |
| `deploy/docker-compose.static.yml` | Docs 与 Website 的独立静态站点部署。 |

## 开发环境

```bash
make dev-up
```

首次启动前先执行 `make dev-init`，从 `backend/.env.example` 生成并补齐本地配置。

开发 Compose 内置轻量资源上限，9 个服务合计约 `7.6C/14.9G`；生产 Compose
使用独立的生产标准。两套固定值分别维护在各自 Compose 文件中。开发容器
使用固定的 `json-file` 日志轮转：单文件最大 `10m`，保留 `3` 个文件；所有
开发服务均配置 Docker 健康检查和 `unless-stopped` 重启策略。Backend、Flink、
Redis 等调试端口默认只绑定 `127.0.0.1`；PostgreSQL 为便于本地工具连接默认监听 `0.0.0.0:5433`，应避免在不可信网络直接使用。Nginx 是统一访问入口，
RustFS API 按 K8s 可访问的内网 IP 绑定。

开发环境默认不启动 website，如需官网单独启动：

```bash
make run-website
```

## 服务拓扑

| 服务 | 容器 | 地址 |
| --- | --- | --- |
| Nginx | `rayflow_nginx_dev` | `http://localhost:8080` |
| Backend | `rayflow_backend_dev` | `http://localhost:3000` |
| Admin | `rayflow_admin_dev` | 通过 Nginx 访问 |
| Docs | `rayflow_docs_dev` | `http://localhost:8003` |
| Worker（内部） | `rayflow_worker_dev` | `http://localhost:8090`（仅 Backend 调用） |
| PostgreSQL | `rayflow_postgres_dev` | `0.0.0.0:5433` |
| Redis | `rayflow_redis_dev` | `localhost:6379` |
| RustFS | `rayflow_rustfs_dev` | API `<本机内网IP>:9000` / Console `localhost:9001` |
| Flink | `rayflow_flink_dev` | REST `localhost:8081` / SQL Gateway `localhost:8083` |

## Flink/Paimon 依赖

Flink 扩展 JAR 目录：

```text
deploy/docker/flink/custom-lib
```

目录约定：

```text
custom-lib/
  rayflow/   RayFlow 管理的系统资源源文件，setup 命令会清理旧版本
  custom/    管理员维护的 Standalone 全局依赖，setup 命令不会清理
```

Compose 只挂载系统 JAR 源目录到 `/opt/rayflow/flink-lib`。Flink 容器启动时在容器内生成 `/opt/flink/lib/rayflow` 运行时视图；外部 Flink 也按同一规则同步运行时级 JAR。其中包含 Paimon runtime、Paimon Action、Paimon CDC、Flink CDC、Kafka、MySQL 驱动、shaded Hadoop 和 `custom/`。S3 Plugin 统一通过 symlink 从 Flink 发行包自带的 `opt` 目录启用，内置 Compose 也按同一方式处理。

准备依赖：

```bash
make setup-flink-paimon
```

下载的 JAR 不进入 Git。Compose 启动命令会按 manifest 自动补齐，也可以先执行该命令预下载。

验证依赖：

```bash
make verify-flink-libs
```

验证 Flink 2.x 与 Paimon 1.x 可用矩阵：

```bash
make verify-flink-paimon-matrix
```

## RustFS / S3

开发环境默认创建：

- `rayflow-artifacts`：Flink JAR 资源和作业依赖。
- `rayflow-lake`：Paimon 示例湖仓。

开发默认凭证：

```text
access key: rustfsadmin
secret key: rustfsadmin
```

容器内后端访问 RustFS：

```text
http://rustfs:9000
```

宿主机或外部 K8s 访问 RustFS（地址以 `make dev-init` 输出为准）：

```text
http://<本机内网IP>:9000
```

## 停止和清理

```bash
make dev-down
```

停止容器并保留数据卷。

```bash
make dev-clean
```

停止并清理数据卷。PostgreSQL 与 RustFS 数据都会丢失。

## 镜像构建容量

K8s Application 镜像由 Worker 串行构建，等待队列默认最多 20 个任务。作业 JAR 通过短期预签名地址流式下载并校验 SHA-256，不会作为 Base64 大对象写进构建请求。可按机器资源覆盖以下变量：

```dotenv
RAYFLOW_WORKER_BUILD_CONCURRENCY=1
RAYFLOW_WORKER_BUILD_QUEUE_SIZE=20
RAYFLOW_WORKER_BUILDKIT_MAX_USED_SPACE=20gb
```

`RAYFLOW_WORKER_BUILDKIT_MAX_USED_SPACE` 约束 Worker 持久化 BuildKit 缓存；提高并发会同时增加 CPU、内存、网络和临时构建空间占用，通常先保持 1。

RayFlow 删除旧作业版本时会删除镜像 Manifest，但 OCI Registry 是否立即回收 Blob 取决于仓库自身的垃圾回收策略。生产仓库必须单独配置保留周期和 GC；这不是 Worker 本地 BuildKit 清理可以替代的。

## 生产部署要点

执行 `make prod-init` 会生成 `deploy/.env`，并保留模板或现有配置中的数据库密码、初始化管理员密码、内置 RustFS 凭证、JWT 与加密密钥，不会自动覆盖这些值。模板值不是生产安全值，首次启动前必须逐项更换。该命令还会探测本机默认网卡 IP，将 `RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT` 更新为 `http://<本机IP>:9000`，并把 `RAYFLOW_RUSTFS_API_BIND` 设置为同一 IP，确保外部 Kubernetes Pod 可以连接 RustFS API；可用 `make prod-init AUTO_K8S_S3_ENDPOINT=0` 关闭此行为。初始化后至少确认：

`make check-prod-env` 会阻止缺少数据库、JWT、加密或对象存储必需项的配置，并对仍在使用模板弱凭据的项目给出警告。已有数据卷轮换数据库或对象存储密码时，必须同步修改服务端凭据，不能只修改 `.env`。

```dotenv
RAYFLOW_IMAGE_REGISTRY=ccr.ccs.tencentyun.com/rayflow
RAYFLOW_DB_PASSWORD=<strong-random-password>
RAYFLOW_JWT_SECRET=<random-secret-at-least-32-bytes>
RAYFLOW_SECRET_ENCRYPTION_KEY=<different-random-encryption-key>
RAYFLOW_SUPER_ADMIN_PASSWORD=<strong-random-password>
RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD=<strong-random-password>
RAYFLOW_ARTIFACT_S3_ACCESS_KEY=<dedicated-access-key>
RAYFLOW_ARTIFACT_S3_SECRET_KEY=<strong-random-secret-key>
```

生产 Compose 的默认镜像 tag 写在 `deploy/docker-compose.yml` 中，并由 `make set-version` 同步更新。通常不需要在 `deploy/.env` 中设置 `RAYFLOW_IMAGE_TAG`；只有需要临时覆盖镜像版本时才手动增加。确认配置并登录镜像仓库后启动：

```bash
make prod-up
make setup-prod
```

`make setup-prod` 是幂等操作，会初始化 `prod` 生产工作空间及基础资源。生产环境固定包含平台级 `内置`、工作空间级 `standalone` 和 `k8s` 三个运行时。`k8s` 运行时的 Namespace 与 ServiceAccount 均为 `flink`；Standalone 默认 REST 地址为 `http://192.168.103.230:8081`，地址和版本可按需覆盖：

```bash
make setup-prod \
  PROD_FLINK_REST_URL=http://192.168.103.230:8081 \
  PROD_FLINK_SQL_GATEWAY_URL=http://192.168.103.230:8083 \
  PROD_FLINK_VERSION=2.2.1
```

未显式设置 `PROD_FLINK_SQL_GATEWAY_URL` 时，如果 REST 地址使用标准 `8081`
端口，`make setup-prod` 会自动使用同一主机的 `8083` 端口。

两个 setup 命令均支持 `SETUP_TARGET=dev|prod`。例如，`make setup-prod SETUP_TARGET=dev` 会在开发数据库生成生产工作空间；`make setup-dev SETUP_TARGET=prod` 会在生产数据库生成开发调试数据。后者会污染生产业务数据，仅应在明确需要时执行。未指定目标时，`setup-dev` 默认使用开发环境，`setup-prod` 默认使用生产环境。

两类初始化数据使用独立的作业镜像 Namespace：开发为 `rayflow-dev`，生产为 `rayflow-prod`。即使共用同一个镜像仓库，同名作业的相同版本也不会互相覆盖。共享的 Flink 基础镜像仍可保留在 `rayflow/flink`，无需重复存储。

运行时的 Flink UI 通过 RayFlow 后端代理打开，浏览器不需要直接访问 Flink 内部地址。如需对接外部数据库或外部 S3/MinIO/RustFS，再修改 `deploy/.env` 中对应地址、账号和 Bucket。Compose 内置 PostgreSQL 默认暴露到宿主机 `0.0.0.0:5432`，便于外部备份任务连接；生产环境应通过防火墙限制来源。

### 生产升级

升级前先备份 PostgreSQL 和 `deploy/.env`。常规升级先执行 `make set-version v=<版本>` 并发布对应镜像；如果生产显式设置了 `RAYFLOW_IMAGE_TAG`，则还需要把它修改为已发布的新版本：

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml \
  exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  > rayflow-before-upgrade.sql

cp deploy/.env deploy/.env.before-upgrade
make prod-upgrade
```

`make prod-upgrade` 会拉取配置的镜像标签、更新容器、清理孤立服务，并等待所有健康检查通过。数据库结构由后端启动时的 Flyway 自动升级；生产环境默认不要写入开发调试数据，只有明确需要时才执行 `make setup-dev SETUP_TARGET=prod`。

完整的升级前检查、数据库边界、回滚原则和故障排查见[升级、回滚与故障排查](./operations)。

如果生产使用外部 S3/MinIO/RustFS，可以移除 Compose 内置 RustFS 服务，但 Bucket 需要提前创建。

生产 Compose 中 RustFS 默认使用官方端口：S3 API `9000`、Console `9001`，并和 Flink REST、Flink SQL Gateway 一样默认只绑定到 `127.0.0.1`。如需让其他机器访问，在 `deploy/.env` 中设置对应监听地址：

```dotenv
RAYFLOW_FLINK_REST_BIND=0.0.0.0
RAYFLOW_FLINK_SQL_GATEWAY_BIND=0.0.0.0
RAYFLOW_RUSTFS_API_BIND=<受控内网IP>
RAYFLOW_RUSTFS_CONSOLE_BIND=<受控内网IP>
```

`0.0.0.0` 表示监听所有网卡；如果只希望内网访问，也可以填具体内网 IP。

生产环境建议在 RayFlow Nginx 前再部署 HTTPS 入口，仅向可信网络开放控制台；PostgreSQL、Redis、Flink 和 RustFS 管理端口保持默认的非公网暴露配置。

## 健康检查

生产 Compose 为后端、Worker、Admin、PostgreSQL、Redis、RustFS、Flink 和
Nginx 配置了健康检查。Nginx 通过代理后的后端接口检查完整入口链路：

```text
/api/health
```

不再建议把 `/health` 直接暴露为 Nginx 根路径代理，避免和前端路由混淆。

所有生产服务默认使用 Docker `json-file` 日志轮转：每个文件最大 `20m`，
最多保留 `3` 个文件。可在 `deploy/.env` 中调整：

```dotenv
RAYFLOW_LOG_MAX_SIZE=20m
RAYFLOW_LOG_MAX_FILE=3
```

主生产 Compose 的固定资源上限至少按约 `12C/24G` 宿主机规划：当前容器 CPU 上限
合计约 `10.25` 核，内存上限约 `19.25G`，还需要为操作系统、Docker、文件缓存和构建临时空间留出余量。
