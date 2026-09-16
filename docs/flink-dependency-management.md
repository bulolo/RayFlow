# Flink 依赖管理（1.3.7）

入口在 **平台设置 → 资源 → 依赖管理**。它管理内置 Flink 的共享依赖，不属于任何工作空间；工作空间的 JAR 页面只管理业务作业 JAR。

## 使用流程

1. 选择 Flink 版本，执行“准备并发布”。系统复用已校验文件；缺失时从 Maven Central 下载、校验官方摘要与 JAR 完整性，再发布该版本的完整运行时清单。
2. “检查依赖”用于维护核验；单个组件可按需准备或重新下载。
3. 内置 Standalone Flink 在**下一次启动**时从 S3 下载、校验并安装清单中的文件。发布不会重启正在运行的 Flink。

需要立即应用已发布清单时，在 **平台设置 → 内置运行时** 对“内置运行时”执行“重启”。Compose 通过 Docker socket 直接重启固定的 Flink 容器；Helm 通过 Kubernetes API 删除内置 Flink Pod，由 Deployment 重建。该操作会中断运行中的作业，不会在发布后自动执行，也不需要宿主机 Agent。

“已下载”表示平台制品存储中存在有效文件；“已发布”表示运行时清单已更新。两者都不表示当前已运行实例已经加载新文件。

目前完整支持 Flink 2.2.1 的 11 项依赖。Flink 2.3.0 的配套缺口尚未解决，因此不能准备或发布完整运行组合，详见[版本支持调研](flink-version-support-research.md)。

此页管理的是内置 Standalone 的共享清单。版本化 Kubernetes Session / Application 应使用目标版本独立的镜像或不可变依赖包，不能与内置 2.2.1 清单混用，详见[双版本运行计划](flink-dual-version-plan.md)。

## 存储与安全边界

- 平台准备区：`flink-dependencies/platform/<profile>/<component>/<version>/<sha256>.jar`。
- 运行时发布区：`flink-runtime/<profile>/<sha256>/<filename>.jar`；清单为 `flink-runtime/<profile>/manifest.tsv`。
- 发布前复制到临时对象并校验；只有完整副本通过校验后才更新清单。平台同时只允许一项依赖任务，避免相互覆盖。
- 启动脚本使用 AWS Signature V4 读取 S3，在容器临时目录验证版本、数量、对象路径和 SHA-256，通过后才切换 `/opt/flink/lib/rayflow`。
- 每次启动都会读取小型清单；容器内清单和全部 JAR 校验值一致时直接复用，只有清单变化、文件缺失或损坏时才重新下载整套依赖。
- 后端和部署配置均不挂载宿主机依赖目录；下载临时文件会删除，不作为运行时来源。

清理只处理平台准备区中未被平台 JAR、作业或作业快照引用的旧文件，不会清理已发布运行时文件或运行中的实例。

## 接口与运维

- `GET /api/platform/flink/dependencies?profileId=flink-2.2.1`
- `POST /api/platform/flink/dependencies/tasks`
- 操作：`PUBLISH_RUNTIME`（页面显示为“准备并发布”）、`PREPARE`、`CHECK`、`REDOWNLOAD`、`CLEANUP`、`RESTART_RUNTIME`（仅“内置运行时”页）。发布始终使用完整清单，并会补齐缺失组件。

已移除本地下载、目录检查、矩阵下载和系统 JAR 初始化命令。Make 只负责构建与部署，不再下载依赖。
