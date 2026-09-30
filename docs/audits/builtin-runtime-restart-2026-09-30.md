# 内置 Flink 重启流程修复 · 2026-09-30

## 原问题

- 创建异步任务只返回 QUEUED，页面却立即提示重启完成。
- Docker 命令退出或 Kubernetes Pod 删除成功即标记成功，没有确认 Flink、SQL Gateway 或安装清单。
- 没有在执行前识别不支持 S3 清单加载的旧容器，或阻止错误版本线及低于清单最低版本的镜像被重启。

## 本轮处理

1. 新增仅平台管理员可读的指定任务查询接口；管理端使用生成 SDK 按任务 ID 轮询，展示后台阶段和结果，处理中禁用再次提交。查询失败保留未知状态并提供重试，不显示成功。
2. Docker 检查目标是正在运行的 Compose `flink` 服务、启动命令包含托管脚本，后续所有操作固定到检查到的容器 ID。
3. Kubernetes 检查唯一 Pod、ReplicaSet/Deployment 归属和单副本配置，替代 Pod 必须具有不同 UID 且属于同一 ReplicaSet。
4. 执行前检查完整 S3 配置、启动脚本协议标记、版本线与最低镜像版本。不支持的旧容器在执行重启前报错，提示先升级/重建；不自动重建旧容器。
5. 重启后检查本地 Flink REST 和 SQL Gateway，并比对已安装 `.manifest.tsv` 的 SHA-256 与任务执行时读取的发布清单。超时、版本或清单不符不能标记成功。等待期间更新任务心跳。
6. 普通执行失败记录 FAILED；线程中断继续记录 INTERRUPTED。页面明确运行时就绪不代表作业恢复。
7. 启动脚本 Docker/Helm 副本同步添加能力标记；Helm 补充 `pods/exec` 权限，用于读取配置和就绪检查。脚本本身的安装、缓存与旧本地 JAR 兼容流程保持原样。

## 边界

- 本轮是重启流程修复，不是执行器架构迁移。Docker 仍由后端通过 CLI/socket 执行，Kubernetes 仍通过后端客户端执行；独立 worker 运维执行器尚未实施。
- 发布依赖清单仍不会自动重启。重启前需安排停机、保存点和作业恢复，此功能不自动恢复作业。
- 就绪判断覆盖 REST、SQL Gateway 及已安装清单；不代表所有连接器或业务 SQL 已端到端验证。
- 没有连接生产服务器，也没有重启真实 Flink 容器或删除真实 Pod。只重启了本地开发后端以加载代码并生成 SDK。

## 验证

- 后端完整 `mvn test`：Server 469 项，SQL Runner 19 项，共 488 项，485 项通过、3 项 PostgreSQL 集成测试因环境未配置跳过。
- 新增 10 项 Docker/版本/等待检查、4 项 Kubernetes 归属/替代 Pod 检查、2 项服务层鉴权/失败状态检查；容器命令和 Kubernetes 操作均模拟，未执行真实重启。
- 前端 `pnpm check`：架构、lint、类型检查通过，56 个文件、239 项测试通过，其中新增 3 项重启页面测试。
- `make gen-sdk` 完成；新增接口已进入 OpenAPI 和生成 SDK，页面直接使用生成接口。
- 管理端独立临时目录生产构建通过。
- `python3 scripts/test_flink_dependencies.py`：12 项通过。
- `helm lint deploy/helm/rayflow`、迁移规范检查、`git diff --check` 通过。
