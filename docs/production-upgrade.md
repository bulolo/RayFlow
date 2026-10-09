# Docker Compose 生产升级

本指南适用于通过 `make prod-up` 或 `make prod-upgrade` 更新 RayFlow 平台服务。它说明通用操作边界；目标版本的迁移、兼容性和回退要求，以该版本对应的发布说明或专项升级指南为准。

## 升级前

1. 阅读目标版本的发布说明和专项升级指南，确认数据库迁移、配置变化及已知兼容限制。
2. 暂停平台写入和新工作流调度，等待工作流、Shell、发布、提交和镜像构建等在途操作完成。
3. 备份 Postgres 数据库，并保存当前 Compose 配置、`.env`、部署脚本和旧镜像版本。备份应放在部署目录之外，限制凭据文件的访问权限；确认备份可读取，并按运维要求验证恢复流程。

   ```sh
   umask 077
   docker exec rayflow_postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > /safe/backup/path/rayflow-before-upgrade.dump
   ```

4. 确认目标 backend、admin、worker 镜像已发布，且 `RAYFLOW_IMAGE_TAG` 与当前代码版本一致。`prod-up` 只拉取镜像，不会从当前源码构建镜像。

## 升级行为

- 已有 Compose 部署只更新 backend、admin、worker，并重建 nginx；Flink、Postgres、Redis 和 RustFS 容器会保留。
- 数据库迁移由新 backend 启动时的 Flyway 自动执行。不要仅切回旧代码或旧镜像作为数据库回退方案；如果迁移后必须回退，应按演练方案恢复升级前数据库备份及匹配的应用镜像和部署文件。
- 保留 Flink 容器不等于验证了运行中作业、工作流或保存点恢复。涉及 Flink 依赖切换、容器配置或运行时重建时，按对应版本指南单独安排维护窗口。
- 不要在升级前执行 `prod-down`；已有容器被移除后，升级入口可能按首次部署处理。

## 升级后验收

- 确认 backend、admin、worker 和 nginx 健康，管理员能够登录。
- 检查 backend 日志中的 Flyway 迁移结果，以及作业、资源、成员和工作流数据。
- 对照升级前记录检查 Flink 容器未被重建，并确认代表性作业和调度状态符合预期。
- 若健康检查或迁移失败，保留容器日志和数据库状态，按目标版本指南处理；不要通过删除 Flyway 历史记录或跳过校验来掩盖迁移问题。

## 版本专项指南

专项指南适用于标题中明确写出的升级路径，不代表其他版本路径已完成同等验证。例如：

- [1.3.6 升级到 1.4.0](upgrade-1.3.6-to-1.4.0.md)
- [1.3.6 升级到 1.3.8](upgrade-1.3.6-to-1.3.8.md)

