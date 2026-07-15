# 外部 Standalone JAR 规范

RayFlow 不通过 Flink REST 或 SQL Gateway 修改外部集群文件系统。外部 Standalone 的公共 JAR 由运维人员安装，并且 SQL Gateway（如独立部署）、JobManager、所有 TaskManager 必须保持完全一致。

## 生成标准目录

先准备并校验系统 JAR，再生成可复制目录：

```bash
make setup-flink-paimon
make prepare-flink-runtime
```

输出目录：

```text
runtime/flink/
└── lib/
    └── rayflow/
        ├── paimon-flink-<flink-line>-<paimon-version>.jar
        ├── paimon-flink-cdc-<paimon-version>.jar
        ├── flink-sql-connector-*-cdc-<version>.jar
        ├── flink-sql-connector-kafka-<version>.jar
        ├── mysql-connector-java-<version>.jar
        ├── flink-shaded-hadoop-2-uber-<version>.jar
        ├── <custom 管理员公共 JAR，可选>
        └── SHA256SUMS
```

这个目录包含 RayFlow Standalone 默认运行时级依赖，不包含 Paimon Action 或作业主 JAR。

## 外部集群目录

将生成目录复制到 SQL Gateway（如独立部署）、每一个 JobManager 和 TaskManager 节点：

```text
<FLINK_HOME>/
├── lib/
│   └── rayflow/
│       ├── paimon-flink-2.2-1.4.2.jar
│       ├── paimon-flink-cdc-1.4.2.jar
│       ├── flink-sql-connector-mysql-cdc-3.6.0-2.2.jar
│       ├── flink-sql-connector-kafka-5.0.0-2.2.jar
│       ├── mysql-connector-java-8.0.27.jar
│       └── flink-shaded-hadoop-2-uber-2.8.3-10.0.jar
└── opt/
    └── flink-s3-fs-hadoop-2.2.1.jar  # Flink 发行包自带，尚未启用
```

S3 Plugin 不属于 `runtime/flink` 公共 JAR，必须从目标 Flink 发行包自身的 `opt` 启用，以确保版本一致。根据外部 Standalone 的部署方式二选一。

### 官方 Docker 镜像

如果容器保留并执行 Flink 官方 `/docker-entrypoint.sh`，先在目标容器内确认 `opt` 中的精确文件名，再在 Flink 容器的环境变量中增加以下配置（Docker Compose 示例）：

```bash
ls "$FLINK_HOME"/opt/flink-s3-fs-hadoop-*.jar
```

```yaml
environment:
  ENABLE_BUILT_IN_PLUGINS: flink-s3-fs-hadoop-2.2.1.jar
```

`ENABLE_BUILT_IN_PLUGINS` 是容器环境变量，不是 `flink-conf.yaml` 配置，也不是需要在容器中执行的命令。官方入口脚本会在 Flink 进程启动前，把 `opt` 中这个 JAR 链接到 `plugins`。变量值必须与目标镜像 `opt` 目录内的文件名完全一致；仅设置环境变量、但绕过官方入口脚本不会生效。

### 裸机、自建服务或自定义入口

在 SQL Gateway（如独立部署）、JobManager 和每个 TaskManager 节点执行：

```bash
rm -rf "$FLINK_HOME/plugins/s3-fs-hadoop"
mkdir -p "$FLINK_HOME/plugins/s3-fs-hadoop"
cp "$FLINK_HOME"/opt/flink-s3-fs-hadoop-*.jar "$FLINK_HOME/plugins/s3-fs-hadoop/"
```

清理的是 RayFlow 规范专用的 `s3-fs-hadoop` 插件目录，目的是避免升级后同时残留多个版本。两种方式不要重复配置。不要把 S3 Plugin 放进 `lib`，也不要把普通 Connector 当作 Plugin 放进 `plugins`。

官方 Docker 方式应重建容器，确保镜像版本、环境变量中的文件名和 `opt` 内容一致；裸机或自建服务应整体重启相关 Flink 进程。

## 安装流程

建议停集群后同步，并使用 `--delete` 清理旧版本：

```bash
rsync -av --delete \
  runtime/flink/lib/rayflow/ \
  root@<jobmanager>:/opt/flink/lib/rayflow/
```

对 SQL Gateway（如独立部署）和所有 TaskManager 节点执行相同同步，然后校验 `SHA256SUMS`、按部署方式启用 S3 Plugin，并重建容器或整体重启 Flink 进程。不能只更新 JobManager；否则 SQL 解析或 TaskManager 运行时仍可能出现 `ClassNotFoundException` 或版本冲突。

## 作业附加依赖

以下 JAR 不进入公共基线，应在 RayFlow 作业中选择“附加 JAR 依赖”：

- Flink CDC：MySQL、PostgreSQL、MongoDB、SQL Server。
- Kafka SQL Connector。
- MySQL JDBC 驱动。
- `paimon-flink-cdc`。
- UDF、业务 SDK 和其他作业专用 JAR。

`paimon-flink-action` 是 JAR 作业主包，应在“JAR 资源”中选择，不是附加依赖。

安装完成后，在运行时配置中把“Standalone 依赖处理方式”设为匹配实际部署的选项。`make setup-dev` 和 `make setup-prod` 创建的 `standalone` 运行时默认使用“运行时级”，表示 Standalone 自行处理全部依赖；这要求 SQL Gateway（如独立部署）、JobManager 和所有 TaskManager 已安装同一套依赖。不确定时应保持“作业级”，由 RayFlow 按作业提交所选依赖。
