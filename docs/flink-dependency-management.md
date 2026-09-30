# Flink 依赖管理

按 Flink 版本线维护 Maven 组件和版本。页面上的文件准备、资源中心登记、内置运行时清单分别显示，清单发布不等于运行中的作业已加载新文件。

## 发布到资源中心

1. 选择版本线，例如 `Flink 2.2.x`，勾选需要的组件。默认不勾选；可用“选择未登记项”批量选择。表格上方两个发布按钮共同使用当前勾选范围。
2. 点击“发布到资源中心”，核对本次组件和版本。版本只能在“维护版本与组件”中修改。
3. 在操作栏下方查看进度、结果和失败重试，等待组件任务完成，资源中心列显示“已在资源中心”及资源 ID。已有记录不代表文件刚完成校验；确认弹窗会区分复用已有记录与待登记项，发布弹窗不提供版本编辑。
4. 在作业的附加 JAR 中选择对应资源；Application 在后续构建镜像时使用，Session 按其运行模式使用。运行时统一管理依赖的 Session 仍使用集群侧的依赖。

“检查依赖”直接检查勾选项，不再二次确认，进度显示在操作栏下方。完成、失败或中断的任务可以关闭，再通过“查看最近结果”打开；新任务自动显示。发布和清理仍需确认。

首次也允许只选一个组件。各组件独立处理，部分失败时成功项保留，重试失败项即可。

- 已登记且版本、兼容版本线、加载用途和校验值符合条件的资源，校验文件后复用，不新增重复记录。
- 新组件文件以校验值隔离保存，再登记平台资源；自定义 Maven group 和 Flink 版本线纳入资源命名，避免同名组件互相覆盖。
- 已有作业的资源 ID、S3 地址不被替换。升级同名组件不会自动升级旧作业，需主动调整作业引用。
- 已登记资源文件损坏时发布失败，保留旧引用，不静默修改旧资源。
- Paimon Action 在资源中心登记为主 JAR（USER_LIB）；内置运行时清单仍可将其安装到 lib。

## 内置 Flink 启动清单

这是独立的使用方式，在组件表格上方操作栏选择“发布内置运行时清单”，当前清单状态和使用说明位于确认弹窗。仅更新内置运行时启动时读取的 S3 清单，不登记资源中心。首次需要完整组件清单，后续可按选中组件增量更新，未选中的已发布项继续保留。

发布不会重启运行中的实例。启用 S3 加载的实例启动时读取清单；等待首次发布的实例会继续启动。1.3.6 保留的旧容器仍使用原本地 JAR，切换加载方式需要另行安排维护。

此前只发布了运行时清单的组件，可再选择“发布到资源中心”；没有准备区文件时可使用已发布副本，校验后登记。

## 文件维护边界

“清理未引用旧下载文件”只清理准备区中符合条件的旧文件；资源中心登记的文件、发布副本和服务器原本地 JAR 均保留。当前不提供已发布平台资源的下架或发布副本回收，内置运行时清单也暂不支持移除组件。

## 1.3.6 升级

本次改动不新增数据库迁移，不批量重写旧资源或旧作业。旧作业无需因为资源登记而重新选择相同依赖；升级组件版本仍由用户明确选择。生产发布前应遵循 [升级说明](upgrade-1.3.6-to-1.3.8.md)。

## 版本与组件维护

入口：平台设置 → 资源 → 依赖管理，仅平台管理员可操作。

可新增如 `2.4.x` 的版本线并维护 Maven Central 的 groupId、artifactId、组件版本和用途。发布、检查、准备和重新下载仅使用已配置版本，任务接口不能覆盖版本。2.2.x 最低支持 2.2.1；2.3.x 默认提供已正式发布的格式组件与通用 JDBC 驱动（见下表），不代表完整业务连接器集合。坐标和校验值通过不代表与目标 Flink 兼容，也不会自动补齐传递依赖或切换运行时镜像。

已有组件的 Maven 坐标不可改名；有下载或运行时发布记录的组件不可直接移除。有依赖任务执行时不能修改档案。

## 存储与接口

- 准备区：`flink-dependencies/platform/<profile>/<component>/<version>/<sha256>.jar`。
- 新资源发布副本：`flink-components/<profile>/<sha256>/<filename>.jar`；复用旧资源时仍保留旧地址。
- 内置运行时副本：`flink-runtime/<profile>/<sha256>/<filename>.jar`；清单：`flink-runtime/<profile>/manifest.tsv`。
- 复制发布文件时先校验临时快照，再写入按内容隔离的对象。运行时清单只在本次全部组件完成后更新；资源中心发布则逐个完成登记。
- `GET /api/platform/flink/dependencies?profileId=flink-2.2.x`：查询状态。
- `POST /api/platform/flink/dependencies/tasks`：`PUBLISH` 发布资源中心，`PUBLISH_RUNTIME` 发布内置运行时清单；二者都必须显式传入非空 `componentIds`。
- 其他动作：`PREPARE`、`CHECK`、`REDOWNLOAD`、`CLEANUP`；`RESTART_RUNTIME` 仍在内置运行时页面操作。
- `POST /api/platform/flink/dependencies/profiles` 新增版本线；`PUT /api/platform/flink/dependencies/profiles/{profileId}` 修改档案。
- `DELETE /api/platform/flink/dependencies/profiles/{profileId}` 仅删除尚未使用的自定义版本线。预置版本线不可删除；有任务、准备文件、资源、运行时记录或发布清单时拒绝删除，可停用保留历史。存储不可访问时也拒绝删除。

启动脚本校验版本、数量、路径和 SHA-256 后才安装文件，优先复用容器中已校验的相同文件。Make 负责构建部署，不下载这些依赖。需要重启内置运行时应用清单时，应在其管理页明确操作并考虑对作业的影响。


## Flink 2.3.x 官方预置（2026-09-30 核对）

| Maven 坐标 | 配置版本 | 用途 |
| --- | --- | --- |
| org.apache.flink:flink-sql-avro | 2.3.0 | Avro SQL 格式 |
| org.apache.flink:flink-sql-avro-confluent-registry | 2.3.0 | Confluent Avro SQL 格式 |
| org.apache.flink:flink-sql-parquet | 2.3.0 | Parquet SQL 格式 |
| com.mysql:mysql-connector-j | 26.7.0 | 通用 MySQL JDBC 驱动，不含 Flink JDBC Connector |

已核对 Maven Central 的正式 JAR 和校验值。未加入尚无 2.3 正式适配发布依据的 Paimon、Kafka SQL、CDC 或旧 Hadoop Uber 包。预置只提供配置，不自动下载、发布、重启或改变作业引用；既有管理员保存的版本线配置优先，不被新预置覆盖。

官方依据：[Flink 2.3 发布说明](https://flink.apache.org/2026/06/25/apache-flink-2.3.0-release-announcement/)、[Avro 格式文档](https://nightlies.apache.org/flink/flink-docs-release-2.3/docs/connectors/table/formats/avro/)、[Flink Maven Central](https://repo.maven.apache.org/maven2/org/apache/flink/)、[MySQL JDBC 正式包](https://repo.maven.apache.org/maven2/com/mysql/mysql-connector-j/26.7.0/)、[CDC 3.6 兼容范围](https://flink.apache.org/2026/03/30/apache-flink-cdc-3.6.0-release-announcement/)、[Paimon 2.0 下载清单](https://paimon.apache.org/docs/2.0/project/download/)。
