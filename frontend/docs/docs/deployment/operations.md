# 升级、回滚与故障排查

本页适用于 Docker Compose 部署。升级以当前已部署版本为起点，应用镜像、数据库迁移、环境文件和外部运行时依赖必须作为一个整体核对。

## 升级前检查

1. 阅读目标版本更新日志，确认是否包含数据库、运行时 JAR 或环境变量变化。
2. 确认 `deploy/.env` 中没有长期覆盖旧版 `RAYFLOW_IMAGE_TAG`。
3. 备份 PostgreSQL、`deploy/.env` 和外部凭据；使用内置 RustFS 时同时备份对应数据卷或 Bucket。
4. 检查磁盘空间，特别是 PostgreSQL、Worker BuildKit、后端 Heap Dump 和 Docker 日志。
5. 确认目标版本的 backend、admin、worker 镜像都已发布，避免混用版本。

```bash
mkdir -p backups
docker compose --env-file deploy/.env -f deploy/docker-compose.yml \
  exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  > backups/rayflow-before-upgrade.sql
cp deploy/.env backups/deploy.env.before-upgrade
```

备份文件包含敏感信息，应限制权限并移出项目目录长期保存。

## 执行升级

代码仓库中的目标分支应与待部署镜像版本一致。生产 Compose 默认镜像标签由 `make set-version` 维护；只有临时覆盖时才在 `deploy/.env` 设置 `RAYFLOW_IMAGE_TAG`。

```bash
git switch <target-version>
git pull --ff-only
make prod-upgrade
```

`prod-upgrade` 会拉取 backend、admin、worker 镜像，更新容器、清理孤立服务并等待健康检查。Flink 运行时依赖由“平台设置 → 依赖管理”准备并发布；后端启动时由 Flyway 自动校验并执行尚未应用的迁移。

升级完成后至少验证：

- `http://<host>:8080/api/health` 返回成功；
- 登录、工作空间切换和顶部栏目切换正常；
- Flink 运行时、对象存储和常用数据源连接测试通过；
- 一个 SQL 校验或预览请求正常；
- Worker 能完成测试作业镜像构建（使用 K8s Application 时）；
- 已启用的定时工作流具有合理的下一次运行时间。

## 数据库迁移边界

Flyway 历史 migration 是升级链，不允许修改、重命名或删除。不要为了让校验通过而手工修改 `flyway_schema_history`。

是否包含数据库结构变化应以目标版本更新日志和 migration 文件为准；没有变化时不要创建空版本文件。

若启动因 migration 失败，应先保存完整日志和数据库备份，定位 SQL、权限、锁或空间问题。不要反复重启已经执行了一部分的非幂等迁移，也不要直接执行 `repair`，除非已经确认数据库实际结构与预期一致。

## 回滚原则

应用回滚不等于数据库回滚。若目标版本执行过向前 migration，旧版程序未必理解新结构：

- 只有确认数据库变化向后兼容时，才可直接把三个应用镜像一起切回旧标签。
- 如果迁移不兼容，应恢复升级前数据库备份，再启动旧版应用。
- 不要只回滚 Admin 或 Backend；前端 SDK、后端 API 和 Worker 镜像协议应保持同一发布版本。
- 回滚不会自动撤销已经提交到外部 Flink/K8s 的作业，应单独核查运行状态。

临时指定旧标签前，先确认该标签仍存在：

```dotenv
RAYFLOW_IMAGE_TAG=<previous-version>
```

然后执行 `make prod-upgrade`。验证完成后记录回滚原因，不要让临时覆盖长期留在 `.env` 而导致下次升级仍拉取旧版本。

## 常用诊断

### 查看容器和健康状态

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml ps
make prod-logs
```

只查看关键服务：

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml \
  logs --tail=300 backend admin worker nginx
```

### 页面打开或切换缓慢

按以下顺序定位：

1. 浏览器 Network 中区分页面 Chunk 下载慢、API Pending、重复请求和接口错误。
2. 请求 `/api/health`，确认不是 Nginx 到 Backend 的链路问题。
3. 查看 Backend 日志和数据库连接池，不要只反复重启前端。
4. 开发运维首开会加载更大的编辑器与作业索引；持续卡顿时检查作业数量、接口耗时和浏览器缓存。
5. 发布新 Admin 后若出现 Chunk 加载错误，硬刷新并确认代理/CDN 没有把旧 HTML 与新静态资源混合缓存。

### 后端无法启动

- 数据库连接失败：核对 `RAYFLOW_DB_*`、PostgreSQL 健康状态和磁盘。
- Flyway 校验失败：确认历史 SQL 未被修改，并核对当前分支与镜像版本。
- 解密失败：确认 `RAYFLOW_SECRET_ENCRYPTION_KEY` 没有被意外替换。
- JVM OOM：检查 `backend_heapdumps` 卷与 `RAYFLOW_BACKEND_JAVA_TOOL_OPTIONS`，同时定位内存增长来源。

### Flink 作业提交失败

- 先执行运行时连接测试，再查看对应执行记录和 Flink 日志。
- 外部 Standalone 检查 JobManager、TaskManager、SQL Gateway 的公共 JAR 是否一致。
- S3 错误检查容器内 Endpoint 与 K8s 可访问 Endpoint 是否混用。
- K8s Application 检查 Namespace、ServiceAccount、CRD、镜像拉取凭据和 Worker 构建日志。

### Worker 构建失败

- 查看 Worker 队列是否已满、构建是否超时、Docker 数据卷是否空间不足。
- 检查 BuildKit 镜像与代理配置。
- 检查镜像仓库登录、证书、命名空间权限和配额。
- Worker 会校验下载 JAR 的 SHA-256；校验失败时应重新上传资源，不要绕过完整性校验。

### RustFS 或 Paimon 无法访问

- Compose 内部通常使用 `http://rustfs:9000`，外部 K8s 不能解析该服务名。
- 检查 `RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT` 是否从 K8s Pod 可达。
- 检查 API 监听地址、防火墙、Bucket、Region 与 path-style 配置。
- 元数据浏览与数据预览是不同链路：前者主要走 Paimon Java API，后者依赖 SQL Gateway。

## 清理命令警告

`make prod-clean` 会删除生产容器和数据卷；它不是普通卸载或回滚命令。`make dev-clean` 和 `make dev-purge` 同样会删除开发数据，其中 `dev-purge` 还会删除 Maven 缓存。执行前必须确认目标环境和备份可恢复。
