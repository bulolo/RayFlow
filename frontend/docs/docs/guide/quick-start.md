# 快速开始

本页用于在本地启动完整 RayFlow 开发环境，并初始化一套可演示的数据。

## 前置要求

- Docker 20.10+
- Docker Compose V2
- Make
- pnpm 10，仅本地单独运行前端或文档站时需要
- Java 17，仅本地编译后端时需要

> 如果本机默认 Java 是 22/26，Maven 编译可能触发 Lombok/Javac 兼容问题。建议执行后端命令时显式使用 Java 17。

## 启动开发环境

```bash
git clone https://github.com/bulolo/RayFlow.git
cd RayFlow

make dev-init
make dev-up
```

`make dev-up` 会按 runtime manifest 自动补齐本地 Flink/Paimon JAR，无需提前手动下载。
该命令以前台方式持续输出日志；后续初始化命令请在另一个终端执行。希望后台启动时可以使用 `make dev-rebuild`。

启动完成后访问：

| 服务 | 地址 |
| --- | --- |
| Admin 控制台 | `http://localhost:8080` |
| 文档站 | `http://localhost:8003` |
| 后端 API | `http://localhost:3000` |
| Flink Web UI | `http://localhost:8081` |
| Flink SQL Gateway | `http://localhost:8083` |
| RustFS S3 API | `http://<本机内网IP>:9000`（以 `make dev-init` 输出为准） |
| RustFS Console | `http://localhost:9001` |
| PostgreSQL | `0.0.0.0:5433` |
| Redis | `localhost:6379` |

## 初始化开发数据

首次启动不要求依次执行所有 setup 命令。后端 Bootstrap 会自动准备系统 Artifact、内置运行时、Paimon Catalog、站内通知和学习示例；按实际测试目标选择下面的附加初始化：

```bash
# 可选：给 default 工作空间增加 K8s Application 运行时和镜像仓库
make setup-default

# 可选：写入本地调试工作空间和运行时
make setup-dev
```

首次启动会由后端 Bootstrap 自动将 `deploy/docker/flink/custom-lib/rayflow` 中的托管 JAR 上传到 Artifact S3 并注册系统资源，无需维护额外的初始化容器。基础启动完成后已经具备：

- 系统必要 Artifact。
- Paimon Catalog。
- 站内通知。
- `learning-paimon-quickstart` Paimon `INSERT INTO` 快速上手作业。
- `learning-paimon-insert-overwrite` Paimon `INSERT OVERWRITE` 对照作业。
- `learning-paimon-ods-dwd-dws` 三节点 ODS -> DWD -> DWS 调度学习工作流。

`make init-system-artifacts` 仅用于版本升级、对象存储文件丢失或数据库资源记录需要重新校准的场景。首次启动不需要额外执行。

`make setup-default` 按需为默认工作空间添加 K8s Application 运行时和镜像仓库；`make setup-dev` 用于一键复刻本地测试环境：创建 `dev` 工作空间，配置测试 Paimon Catalog、StarRocks、Debezium/Kafka Connect、Kafka 和 `standalone`、`k8s`、`k8s-cdc` Flink 运行时。两个命令创建的 K8s 运行时都默认读取 `~/.kube/data-center-config` 并加密保存 kubeconfig，也可用 `DEV_TEST_KUBECONFIG_PATH` 覆盖路径。`setup-dev` 还会从测试 Kafka Connect 自动恢复 Debezium CDC 作业及当前部署状态，并直接从 StarRocks `default_catalog.scm` 恢复表和物化视图部署作业。测试连接通过 `backend/.env` 中的 `DEV_TEST_*` 参数配置，仓库不保存实际凭据。它还会安装 StreamPark 迁移插件，并从同一文件的 `STREAMPARK_*` 配置写入数据库来源；也可以通过完整的 `STREAMPARK_*` 连接参数临时覆盖。未配置 StreamPark 来源时只跳过该来源，不影响其他测试资源初始化。

开发默认账号：

| 角色 | 账号 | 密码 |
| --- | --- | --- |
| 超级管理员 | `superadmin@rayflow.cn` | `superadmin123` |
| 默认租户管理员 | `admin@rayflow.cn` | `admin123` |

这些凭据仅用于本地开发。任何共享、测试或生产环境都必须在首次对外开放前修改，并重新生成 JWT 与配置加密密钥。

## 更新 Flink/Paimon 运行依赖

内置 Flink 的系统 JAR 源文件通过 `deploy/docker/flink/custom-lib` 管理，启动时会按 runtime manifest 自动补齐。它们会由后端 Bootstrap 注册到资源中心，并不代表全部进入 Standalone 全局 classpath。需要预下载或验证其他版本时可显式执行：

```bash
make setup-flink-paimon
```

交互式默认值：

```text
Flink 版本或版本线 [2.2.1]
Paimon 版本 [1.4.2]
Flink CDC Maven 版本 [3.6.0-2.2]
Flink Kafka Connector 版本 [5.0.0-2.2]
MySQL 驱动版本 [8.0.27]
Flink Shaded Hadoop 版本 [2.8.3-10.0]
```

确实需要所有内置 Standalone 作业共享、并由管理员负责版本兼容的自定义 JAR 放在：

```text
deploy/docker/flink/custom-lib/custom
```

RayFlow 管理的 JAR 放在：

```text
deploy/docker/flink/custom-lib/rayflow
```

`make setup-flink-paimon` 只清理 `rayflow` 目录，不清理 `custom`。

内置 Standalone 会从 `custom-lib` 源目录在容器内生成 `/opt/flink/lib/rayflow` 运行时视图；Paimon、Paimon Action、CDC、Kafka、MySQL 驱动等默认依赖进入 Flink 全局 classpath。S3 Plugin 通过 symlink 从 Flink 的 `opt` 目录启用。业务 UDF、业务 SDK 和未纳入默认运行时级目录的其他连接器或驱动，应上传到资源中心，并在作业的“附加 JAR 依赖”中选择。K8s Application 则按资源中心的“JAR 用途”写入作业镜像。

`make setup-flink-paimon` 会准备并校验 `custom-lib` 源目录；内置 Flink 启动时自动生成运行时视图，外部 Flink 按 `make prepare-flink-runtime` 输出的 rsync 命令同步运行时级 JAR。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `make dev-up` | 启动开发环境，不启动官网 website。 |
| `make dev-down` | 停止开发环境，保留数据卷。 |
| `make dev-clean` | 停止并清理数据卷。 |
| `make setup-default` | 初始化默认工作空间的 K8s 运行时和镜像仓库。 |
| `make setup-dev` | 一键初始化本地测试工作空间、外部资源、测试任务和 StreamPark 迁移插件。 |
| `make gen-sdk` | 从 OpenAPI 生成 Admin TypeScript SDK。 |
| `make format` | 自动修复 Admin 与 Website 可格式化的 ESLint 问题。 |
| `make check-all` | 执行后端、Worker、Admin、Website、Docs、维护脚本和 Git 空白检查。 |
| `make migration-verify` | 校验 Flyway 迁移规范。 |
| `make verify-flink-libs` | 校验 Flink/Paimon 运行依赖。 |

## 本地单独运行文档站

```bash
pnpm --dir frontend/docs install
pnpm --dir frontend/docs dev
```

默认监听 `http://localhost:8003`。
