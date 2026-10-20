# 资源中心

资源中心是 RayFlow 的连接资源与作业依赖管理入口。它把 Flink Runtime、Paimon Catalog、StarRocks、Fluss、Debezium、Kafka、JAR 和工作空间对象存储统一托管，避免把连接参数、对象存储路径和依赖包散落在作业 SQL 或服务器目录中。

![资源中心](/screenshots/3.png)

## Paimon Catalog

Paimon Catalog 用于浏览湖仓元数据和表文件。

![Paimon 湖仓浏览](/screenshots/4.png)

支持能力：

- Catalog 连接登记和检测。
- Database/Table 树形浏览。
- Schema 与表定义查看。
- Snapshot、manifest、index 和文件目录浏览。
- manifest、index-manifest、index 文件的结构化读取。
- 数据预览，默认通过 Flink SQL Gateway 查询前 100 行。

### 缓存策略

Paimon 浏览会缓存 Database、Table、Schema、表定义和文件目录，默认 3 小时。点击刷新会使用 `refresh=true` 绕过缓存。

为避免首次打开看到空目录，后端不会缓存空的 Database/Table 结果；前端首次拿到空 Database 时也会自动刷新一次。

### 使用建议

- Catalog 的 S3 endpoint、access key、secret key 只保存在后端，前端只展示脱敏状态。
- 如果浏览失败，优先检查 S3 endpoint、path style、warehouse、Paimon/Flink 版本和后端依赖。
- 预览查询依赖 SQL Gateway；如果只需要元数据浏览，Paimon Java API 已可独立完成大部分操作。

## StarRocks

StarRocks 连接用于浏览数仓库表、预览数据和执行常用管理操作。

![StarRocks 管理](/screenshots/6.png)

支持能力：

- 连接登记和连接测试。
- Database/Object 树形浏览。
- 表、视图、物化视图定义查看。
- Schema、分区和数据预览。
- SQL 命令窗口，默认限制返回行数。
- 物化视图刷新、强制刷新、取消刷新。
- 表/物化视图删除和清空等高危操作入口。

## Flink 运行时

Flink 运行时用于登记可提交作业的 Flink 集群。

支持的运行闭环：

- 内置 Flink Standalone Session。
- Flink REST API。
- Flink SQL Gateway。
- 运行时连接测试。
- Flink UI 跳转。
- K8s Operator Application 镜像发布与独立 `FlinkDeployment`。
- K8s Namespace、CRD、ServiceAccount 和访问权限预检。
- Operator Savepoint、执行诊断、取消与资源回收。

K8s Application 默认面向 Flink `2.2.x`，目标集群需要安装支持 `v2_2` 的 Flink Kubernetes Operator。运行时保存的内联 Kubeconfig 会加密存储，接口只返回掩码；更新运行时时保留掩码即可沿用已有凭据。K8s Application 的 Savepoint 通过 Operator nonce 触发，Checkpoint 状态请从执行记录的 K8s 诊断查看。

## Flink JAR 资源

JAR 资源用于管理作业主包和 SQL 作业依赖。

单个上传文件上限为 256 MB。后端会校验 JAR 结构并计算 SHA-256；删除未被作业引用的上传资源时，会同步删除对应 S3 对象。

推荐流程：

1. 上传 JAR 到资源中心。
2. 后端写入 S3，例如 `s3://rayflow-artifacts/flink-jars/test/my-job-<version>.jar`。
3. SQL 作业把它作为依赖 JAR。
4. JAR 作业把它作为主程序包。

加载方式：

- Standalone REST 作业：通过 Flink 2.2 的 `pipeline.jars` 随作业分发。
- SQL Gateway 作业：通过 `ADD JAR 's3://...'` 加载。
- Standalone 运行时级：内置 Flink 启动时从 S3 安装已发布清单；外部 Standalone 由其部署系统接入相同清单。发布不触发运行中实例重启。
- JAR 作业主包：RayFlow 后端从 S3 下载临时文件，再上传到 Flink JobManager；提交完成后清理 JobManager 上传目录。
- K8s Application：Worker 通过短期预签名地址流式下载并校验 SHA-256，再按资源的“JAR 用途”写入当前作业镜像。这个字段用于区分作业依赖、运行时依赖和 Plugin；K8s 镜像内会分别落到 `/opt/flink/usrlib`、`/opt/flink/lib` 或 `/opt/flink/plugins/<目录>`。Flink Application Mode 的作业主包通过 `jarURI` 引用 `local:///opt/flink/usrlib/...`，因此“作业依赖”是主 JAR、UDF 和作业专属依赖的默认选择。

内置 Standalone 全局加载容器内 `/opt/flink/lib/rayflow` 中的 Paimon、Paimon Action、Paimon CDC、Flink CDC、Kafka、MySQL 驱动、shaded Hadoop，以及管理员显式放入 `custom/` 的全局 JAR；S3 Plugin 通过 symlink 从 Flink 自带的 `opt` 目录启用。外部 Standalone 的全局 `lib` 无法通过标准 REST API 可靠枚举，如果管理员已经全局安装同一 JAR，请勿在作业中重复选择不同版本。

受控外部集群请按[外部 Standalone JAR 规范](./flink-standalone-jars)安装，并把运行时的“Standalone 依赖处理方式”设为匹配实际部署的选项。已全局安装作业需要的公共依赖时选择“运行时级”；不确定是否完成安装时保持“作业级”，RayFlow 将按作业提交所选依赖。

## Flink Java UDF

新建 UDF 时先选择编译目标 Flink 运行时。Worker 按该运行时的精确版本解析 `flink-table-common` 编译依赖，资源会记录对应的兼容版本线；试运行也使用同一运行时。一个已编译 UDF 不能自动改成兼容另一条 Flink 版本线，切换运行时后应为目标版本重新编译并登记新版本。

平台设置中的 Flink 依赖管理负责 Connector 等运行时 JAR 的准备与发布，不会切换 Flink 镜像，也不会更改 UDF 编译版本。升级内置 Flink 时，需要同时部署目标版本镜像、选择并发布匹配的依赖 profile，再为目标运行时重新编译 UDF。当前 `flink-2.3.x` profile 的组件清单尚不完整，发布前应先补齐并核对目标版本所需组件。

## Fluss 集群

Fluss 作为实时数据通道资源入口，提供集群登记、连接检测、Topic 列表与统计，以及 Topic 的创建、修改和删除。当前边界不包含 Schema Registry、细粒度 ACL 和消费链路监控；这些能力仍由外部 Fluss 配套系统负责。

## Debezium CDC

Debezium 资源包含 Connector 连接与 CDC 部署作业两部分：

- 登记 Kafka Connect / Debezium 服务并检测连通性。
- 查看远端 Connector 与 Task 状态，执行暂停、恢复、重启和删除。
- 管理 CDC 作业定义、分组和来源表检查。
- 部署、卸载、重置并同步实际部署状态。

RayFlow 保存的是期望配置和最近同步状态，远端 Kafka Connect 才是 Connector 实际运行状态的权威来源。生产变更前应检查快照模式、Topic 前缀、Schema History、目标表和重复消费风险。

## Kafka 集群

Kafka 页面提供集群连接、Broker、Topic 和 Consumer 基础运维能力：

- 创建并检测 Kafka 集群连接。
- 查看 Broker 信息。
- 创建、查看和删除 Topic，检查分区与配置。
- 查看 Consumer Group 与消费进度。

删除 Topic 属于高风险操作，是否真正删除还取决于 Broker 的 `delete.topic.enable`。生产环境应使用受限账号，并避免把平台连接配置成集群超级用户。

## 工作空间对象存储

工作空间对象存储入口用于浏览当前租户可见的 Artifact 对象，支持预览和下载。平台级 Bucket、上传和清理由超级管理员在平台设置中处理。对象删除前应确认没有被作业版本、JAR 资源或运行时快照引用。

## 租户隔离

资源中心资源按租户隔离。一个租户下配置的连接、JAR 和运行时不会被其他租户直接感知或引用。超级管理员可以跨租户进入管理视图，但业务资源仍按租户边界组织。
