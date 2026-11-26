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

在组件表格上方的操作栏选择“发布内置运行时启动清单”。确认弹窗会显示当前清单状态和使用说明。发布范围为内置运行时启动时读取的 S3 清单。首次需要选择全部组件，后续可增量更新，未选中的已发布项继续保留。

Docker Compose 开发环境从 S3 安装依赖。等待首次发布的实例在读到清单后会继续启动。已运行的实例需要通过重启来加载新清单。生产 Compose 的本地兼容路径通过 `RAYFLOW_FLINK_LIB_DIR` 配置，依赖它的旧部署可在切到 S3 后移除本地 JAR。

此前只发布了运行时清单的组件，可再选择“发布到资源中心”；没有准备区文件时可使用已发布副本，校验后登记。

## 手动重启内置运行时

入口：平台管理 → 内置运行时 → 重启。发布清单仍不会自动重启。

- 请求成功只表示任务已入队；页面按任务 ID 查询排队、检查、重启、等待就绪、成功或失败，处理中禁止重复提交。
- 执行前检查部署目标、S3 配置、启动脚本能力、版本线和最低 Flink 镜像版本。旧容器缺少新环境或脚本能力时拒绝重启，需另行安排运行时升级/重建；不会自动重建容器。
- Docker 模式检查配置的容器属于 Compose 的 `flink` 服务，并使用检查得到的容器 ID 执行重启，避免名称变化导致目标替换。
- Kubernetes 模式检查唯一 Pod 归属单副本内置 Flink Deployment，再删除该 Pod；只检查同一 ReplicaSet 的新 Pod。Helm 为该检查补充了 `pods/exec` 权限；自定义 RBAC 也需提供相应权限。
- 操作完成后等待 Flink REST 与 SQL Gateway 响应，并核对容器 `.manifest.tsv` 的 SHA-256 是否与任务执行时的已发布清单一致，全部通过才标记成功。就绪等待默认 600 秒，可由后端环境变量 `RAYFLOW_BUILTIN_FLINK_READY_TIMEOUT_SECONDS` 调整。
- 运行时就绪不代表作业已恢复。此操作影响该共享运行时上的所有工作空间作业，须先安排停机、保存点及后续恢复。

当前部署执行机制由后端调用 Docker CLI 或 Kubernetes API。将执行权限迁移到独立 worker 尚未实施。

## 文件维护边界

“清理未引用旧下载文件”只清理准备区中符合条件的旧文件；资源中心登记的文件、发布副本和服务器原本地 JAR 均保留。当前不提供已发布平台资源的下架或发布副本回收，内置运行时清单也暂不支持移除组件。

## 平台升级边界

平台升级或发布依赖清单不会批量重写旧资源、旧作业或已有作业的附加 JAR 引用。相同依赖资源发布后，旧作业继续使用原引用；升级某个作业的组件版本仍需主动修改其 JAR 引用并按作业发布流程处理。生产升级按[通用升级指南](production-upgrade.md)和目标版本发布说明执行。

## 版本与组件维护

入口：平台设置 → 资源 → 依赖管理，仅平台管理员可操作。

可新增如 `2.4.x` 的版本线并维护 Maven Central 的 groupId、artifactId、组件版本和用途。发布、检查、准备和重新下载仅使用已配置版本，任务接口不能覆盖版本。2.2.x 最低支持 2.2.1；2.3.x 仅从 2.2.x 的组件范围内选择预置项，目前保留同款通用 MySQL JDBC 驱动，其余待确认正式适配。坐标和校验值通过不代表与目标 Flink 兼容，也不会自动补齐传递依赖或切换运行时镜像。

已有组件的 Maven 坐标不可改名；有下载或运行时发布记录的组件不可直接移除。有依赖任务执行时不能修改档案。

## 存储与接口

- 准备区：`flink-dependencies/platform/<profile>/<component>/<version>/<sha256>.jar`。
- 新资源发布副本：`flink-components/<profile>/<sha256>/<filename>.jar`；复用旧资源时仍保留旧地址。
- 内置运行时副本：`flink-runtime/<profile>/<sha256>/<filename>.jar`；清单：`flink-runtime/<profile>/manifest.tsv`。
- 复制发布文件时先校验临时快照，再写入按内容隔离的对象。运行时清单只在本次全部组件完成后更新；资源中心发布则逐个完成登记。
- `GET /api/platform/flink/dependencies?profileId=flink-2.2.x`：查询状态。
- `POST /api/platform/flink/dependencies/tasks`：`PUBLISH` 发布资源中心，`PUBLISH_RUNTIME` 发布内置运行时清单；二者都必须显式传入非空 `componentIds`。
- `GET /api/platform/flink/dependencies/tasks/{id}`：平台管理员查询指定平台任务，避免以最近一次任务替代正在跟踪的任务。
- 其他动作：`PREPARE`、`CHECK`、`REDOWNLOAD`、`CLEANUP`；`RESTART_RUNTIME` 仍在内置运行时页面操作。
- `POST /api/platform/flink/dependencies/profiles` 新增版本线；`PUT /api/platform/flink/dependencies/profiles/{profileId}` 修改档案。
- `DELETE /api/platform/flink/dependencies/profiles/{profileId}` 仅删除尚未使用的自定义版本线。预置版本线不可删除；有任务、准备文件、资源、运行时记录或发布清单时拒绝删除，可停用保留历史。存储不可访问时也拒绝删除。

启动脚本校验版本、数量、路径和 SHA-256 后才安装文件，优先复用容器中已校验的相同文件。Make 负责构建部署，不下载这些依赖。需要重启内置运行时应用清单时，应在其管理页明确操作并考虑对作业的影响。


## Flink 2.3.x 官方预置（2026-09-30 核对）

| Maven 坐标 | 配置版本 | 用途 |
| --- | --- | --- |
| mysql:mysql-connector-java | 与 2.2.x 相同，当前 8.0.27 | 通用 MySQL JDBC 驱动，不含 Flink JDBC Connector |

以 2.2.x 的现有组件清单为范围，不额外引入 Avro、Confluent Avro、Parquet，也不单独升级 MySQL 驱动。未加入尚无 2.3 正式适配发布依据的 Paimon、Kafka SQL、CDC 或旧 Hadoop Uber 包。预置只提供配置，不自动下载、发布、重启或改变作业引用；既有管理员保存的版本线配置优先，不被新预置覆盖。

官方依据：[Flink 2.3 发布说明](https://flink.apache.org/2026/06/25/apache-flink-2.3.0-release-announcement/)、[Flink Maven Central](https://repo.maven.apache.org/maven2/org/apache/flink/)、[MySQL JDBC 正式包](https://repo.maven.apache.org/maven2/mysql/mysql-connector-java/8.0.27/)、[CDC 3.6 兼容范围](https://flink.apache.org/2026/03/30/apache-flink-cdc-3.6.0-release-announcement/)、[Paimon 2.0 下载清单](https://paimon.apache.org/docs/2.0/project/download/)。
