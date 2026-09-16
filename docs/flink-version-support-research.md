# 版本支持页调研依据

> 1.3.7 已改为网页管理 S3 依赖，并移除本地准备命令。当前实现以 [依赖管理说明](flink-dependency-management.md) 为准；下文旧命令仅为历史调研或规划记录。


核对日期：2026-09-16。范围：Flink 2.2.x、2.3.x 的 13 项外部组件，以及页面中的下载命令和 Runner 接入说明。

## 判定规则

- 官方文档或发布矩阵明确列出的组合，才标为对应 Flink 版本可用。
- Maven 正式产物存在只证明已发布，不单独证明运行兼容。
- “官方支持范围未包含 2.3.x”表示当前正式支持矩阵未覆盖该版本，不推断其绝对无法运行。
- JDBC 按 JDBC、Java、数据库及调用它的 Connector 要求选用，不使用 Flink 版本后缀判断。
- Hadoop 按环境选配；不把现有 2.8.3-10.0 自动认定为 Flink 2.3 的配套版本。
- 官方兼容信息与本项目是否已下载、构建、安装分开。页面显示参考组合，不是集群探测结果。

## 逐项依据

| 组件 | 用途与结论 | 官方依据 |
| --- | --- | --- |
| Apache Flink | 流批计算及 SQL 执行；2.2.1、2.3.0 均有正式发行记录 | [2.2.1 发布](https://flink.apache.org/2026/05/15/apache-flink-2.2.1-release-announcement/)、[2.3.0 发布](https://flink.apache.org/2026/06/25/apache-flink-2.3.0-release-announcement/) |
| Paimon Flink Adapter | 湖表读写。1.4.2、2.0.0 提供 Flink 2.2 Adapter；2.0.0 支持列表不含 2.3 | [1.4 快速开始](https://paimon.apache.org/docs/1.4/flink/quick-start/)、[2.0 快速开始](https://paimon.apache.org/docs/2.0/flink/quick-start/) |
| Paimon S3 | Paimon 访问 S3 兼容存储；随 Paimon 配套。Flink 中读写 Paimon 仍需 Adapter；已有 Flink S3 访问配置时可不单独配置此插件 | [1.4 文件系统](https://paimon.apache.org/docs/1.4/maintenance/filesystems/#s3)、[2.0 文件系统](https://paimon.apache.org/docs/2.0/maintenance/filesystems/) |
| Paimon Action | 表压缩、合并、分区维护；2.0.0 的 Flink 正式支持范围未列 2.3 | [1.4 Action](https://paimon.apache.org/docs/1.4/flink/action-jars/)、[2.0 Action](https://paimon.apache.org/docs/2.0/flink/action-jars/)、[2.0 支持范围](https://paimon.apache.org/docs/2.0/flink/quick-start/) |
| Paimon CDC | 将数据库变更同步到 Paimon；正式包已发布，不能由此推定支持 Flink 2.3 | [CDC 用途](https://paimon.apache.org/docs/1.4/cdc-ingestion/overview/)、[正式产物记录](https://repo.maven.apache.org/maven2/org/apache/paimon/paimon-flink-cdc/maven-metadata.xml)、[2.0 支持范围](https://paimon.apache.org/docs/2.0/flink/quick-start/) |
| Kafka SQL Connector | SQL 读写 Kafka；5.0.0-2.2 有正式依赖说明，Flink 2.3 文档明确尚无对应 Connector | [2.2 Kafka](https://nightlies.apache.org/flink/flink-docs-release-2.2/docs/connectors/table/kafka/)、[2.3 Kafka](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/connectors/table/kafka/) |
| MySQL CDC | MySQL 全量及增量采集；CDC 3.6 支持 Flink 1.20.x、2.2.x，未列 2.3.x | [CDC 3.6 矩阵及功能](https://nightlies.apache.org/flink/flink-cdc-docs-release-3.6/docs/connectors/flink-sources/overview/) |
| PostgreSQL CDC | PostgreSQL 全量及增量采集；同一 CDC 3.6 支持矩阵 | [CDC 3.6 矩阵及功能](https://nightlies.apache.org/flink/flink-cdc-docs-release-3.6/docs/connectors/flink-sources/overview/) |
| MongoDB CDC | MongoDB 全量及增量采集；同一 CDC 3.6 支持矩阵 | [CDC 3.6 矩阵及功能](https://nightlies.apache.org/flink/flink-cdc-docs-release-3.6/docs/connectors/flink-sources/overview/) |
| SQL Server CDC | SQL Server 全量及增量采集；同一 CDC 3.6 支持矩阵 | [CDC 3.6 矩阵及功能](https://nightlies.apache.org/flink/flink-cdc-docs-release-3.6/docs/connectors/flink-sources/overview/) |
| MySQL JDBC Driver | 8.0.27 实现 JDBC 4.2，官方说明适用于 MySQL 5.6、5.7、8.0。通用驱动可用不等于 Flink JDBC/CDC Connector 已支持 2.3 | [8.0.27 发布说明](https://dev.mysql.com/doc/relnotes/connector-j/en/news-8-0-27.html) |
| Flink Shaded Hadoop | 补充 Hadoop 类库。Paimon 文档允许用 HADOOP_CLASSPATH 中的 Hadoop 类库替代；2.3 的 HDFS 依赖按实际环境选择。Flink S3 插件为独立方案 | [Paimon Hadoop 配置](https://paimon.apache.org/docs/1.4/flink/quick-start/#start)、[Flink 2.3 文件系统](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/deployment/filesystems/overview/) |
| Flink Kubernetes Operator | Kubernetes 作业管理；1.15.0 发布矩阵包含 2.2.x；1.16.0 同时包含 2.2.x、2.3.x | [1.15.0 发布矩阵](https://flink.apache.org/2026/05/26/apache-flink-kubernetes-operator-1.15.0-release-announcement/)、[1.16.0 发布矩阵](https://flink.apache.org/2026/09/15/apache-flink-kubernetes-operator-1.16.0-release-announcement/) |

## Operator“最低版本”纠正

发布矩阵只能证明该发行版明确支持哪些版本，不能单凭其内容证明所有更早版本都不支持。

核对正式 tag 的 `FlinkVersion` 枚举：

- [Operator 1.14.0 源码](https://github.com/apache/flink-kubernetes-operator/blob/release-1.14.0/flink-kubernetes-operator-api/src/main/java/org/apache/flink/kubernetes/operator/api/spec/FlinkVersion.java)已含 `v2_2`。
- [Operator 1.15.0 源码](https://github.com/apache/flink-kubernetes-operator/blob/release-1.15.0/flink-kubernetes-operator-api/src/main/java/org/apache/flink/kubernetes/operator/api/spec/FlinkVersion.java)已含 `v2_3`。

枚举可接受值也不等于全部运行场景已经验证。因此撤回页面之前的绝对“最低官方支持版本”表述，改为明确标注发行矩阵确认的组合；没有足够依据时不填写绝对最低要求。

## 正式产物核对

本次读取 Maven Central POM 均返回 HTTP 200：

- `org.apache.paimon` 下的 `paimon-flink-2.2`、`paimon-s3`、`paimon-flink-action`、`paimon-flink-cdc`：分别核对 1.4.2、2.0.0。
- `org.apache.flink:flink-sql-connector-{mysql,postgres,mongodb,sqlserver}-cdc:3.6.0-2.2`。
- `org.apache.flink:flink-sql-connector-kafka:5.0.0-2.2`。
- `org.apache.flink:flink-shaded-hadoop-2-uber:2.8.3-10.0`。
- `mysql:mysql-connector-java:8.0.27`。

同日核对四种 CDC 元数据，最新列出的正式组合为 3.6.0-1.20 和 3.6.0-2.2；未发现 -2.3 包。Paimon `paimon-flink-2.3` 元数据未找到。结论同时结合官方支持矩阵，未将 HTTP 状态作为唯一兼容依据。

## 本地功能依据

基线精确版本来自 [运行时清单](../backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties)。页面各项外部支持依据如上；基线选择本身不是官方唯一推荐或最低要求。

四个命令逐条核对 [Makefile](../Makefile)、[下载脚本](../scripts/setup_flink_paimon_libs.sh)、[下载链路检查](../scripts/verify_flink_paimon_matrix.sh)、[运行时准备脚本](../scripts/prepare_flink_runtime.sh)：

| 命令 | 实际行为 |
| --- | --- |
| `make setup-flink-paimon` | 下载及检查；可清理旧包、写入 backend/.env；随后检查运行时依赖并输出部署说明 |
| `make verify-flink-libs` | 补齐缺失包并检查；WRITE_ENV=0、CLEAN_STALE=0 |
| `make verify-flink-paimon-matrix` | 临时目录重新下载并检查 JAR；不执行作业兼容性测试 |
| `make prepare-flink-runtime` | 补齐、清理依赖并输出说明；不自动同步外部集群 |

命令允许覆盖部分版本参数，但当前没有按 Runtime Profile 隔离两套依赖的完整流程。

Runner 的 Flink 依赖由 [父 POM](../backend/pom.xml)的 `flink.version` 和 [Runner POM](../backend/rayflow-flink-sql-runner/pom.xml)确定。按目标版本构建与测试是平台接入要求，不将“尚未构建”标为外部组件不支持，也未声称已完成 2.3 集成验收。
