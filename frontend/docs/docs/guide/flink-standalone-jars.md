# 外部 Standalone JAR 规范

RayFlow 不通过 Flink REST 或 SQL Gateway 修改外部集群文件系统。外部 Standalone 的运行时级依赖由运维人员安装，并且 SQL Gateway（如独立部署）、JobManager、所有 TaskManager 必须保持完全一致。

## 准备源目录

先准备并校验系统 JAR：

```bash
make setup-flink-paimon
make prepare-flink-runtime
```

源目录：

```text
deploy/docker/flink/custom-lib/
├── rayflow/
│   ├── paimon-flink-<flink-line>-<paimon-version>.jar
│   ├── paimon-flink-action-<paimon-version>.jar
│   ├── paimon-flink-cdc-<paimon-version>.jar
│   ├── flink-sql-connector-*-cdc-<version>.jar
│   ├── flink-sql-connector-kafka-<version>.jar
│   ├── mysql-connector-java-<version>.jar
│   └── flink-shaded-hadoop-2-uber-<version>.jar
└── custom/
    └── <管理员全局 JAR，可选>
```

`rayflow/` 是系统 JAR 源目录，包含资源中心需要注册的系统 JAR。Standalone 运行时级使用 Flink 全局 classpath，因此同步到外部集群时必须排除 `paimon-flink-action-*`；它是 JAR 作业主包，不是全局运行时依赖。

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

S3 Plugin 不属于 `<FLINK_HOME>/lib/rayflow` 运行时级依赖目录，必须从目标 Flink 发行包自身的 `opt` 启用，以确保版本一致。RayFlow 统一使用 symlink 启用方式，内置 Docker Compose、外部 Docker、裸机和自建服务都遵循同一目录结构。

在 SQL Gateway（如独立部署）、JobManager 和每个 TaskManager 节点执行：

```bash
FLINK_HOME=/opt/flink
S3_JAR="$(find "$FLINK_HOME/opt" -maxdepth 1 -name 'flink-s3-fs-hadoop-*.jar' | sort | head -n 1)"
test -n "$S3_JAR"
rm -rf "$FLINK_HOME/plugins/s3-fs-hadoop"
mkdir -p "$FLINK_HOME/plugins/s3-fs-hadoop"
ln -s "$S3_JAR" "$FLINK_HOME/plugins/s3-fs-hadoop/$(basename "$S3_JAR")"
```

清理的是 RayFlow 规范专用的 `s3-fs-hadoop` 插件目录，目的是避免升级后同时残留多个版本。不要把 S3 Plugin 放进 `lib`，也不要把普通 Connector 当作 Plugin 放进 `plugins`。

Docker 部署应重建容器或重新执行启动脚本，裸机或自建服务应整体重启相关 Flink 进程。

## 安装流程

建议停集群后同步，并使用 `--delete` 清理旧版本：

```bash
rsync -av --delete \
  --exclude 'paimon-flink-action-*.jar' \
  deploy/docker/flink/custom-lib/rayflow/ \
  root@<jobmanager>:/opt/flink/lib/rayflow/

rsync -av \
  deploy/docker/flink/custom-lib/custom/ \
  root@<jobmanager>:/opt/flink/lib/rayflow/
```

对 SQL Gateway（如独立部署）和所有 TaskManager 节点执行相同同步，然后按部署方式启用 S3 Plugin，并重建容器或整体重启 Flink 进程。不能只更新 JobManager；否则 SQL 解析或 TaskManager 运行时仍可能出现 `ClassNotFoundException` 或版本冲突。

## 作业附加依赖

运行时级目录已经包含默认的 Paimon、CDC、Kafka、MySQL 驱动和 Hadoop 依赖。以下内容不进入该目录，应按作业管理：

- UDF、业务 SDK 和其他作业专用 JAR。
- 未纳入 RayFlow 默认运行时级依赖的其他连接器或驱动。

`paimon-flink-action` 是 JAR 作业主包，应在“JAR 资源”中选择，不是附加依赖。

安装完成后，在运行时配置中把“Standalone 依赖处理方式”设为匹配实际部署的选项。`make setup-dev` 和 `make setup-prod` 创建的 `standalone` 运行时默认使用“运行时级”，表示 Standalone 自行处理全部依赖；这要求 SQL Gateway（如独立部署）、JobManager 和所有 TaskManager 已安装同一套依赖。不确定时应保持“作业级”，由 RayFlow 按作业提交所选依赖。
