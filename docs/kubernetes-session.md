# Kubernetes Session

部署模式包括 Standalone、Kubernetes Session、Kubernetes Application。Kubernetes Session 是可版本化的共享集群：Flink 2.2.x 与 2.3.x 必须是两个独立运行时，不能在同一个 Session 中混用。新增 Session 不迁移、不替换已有运行时，也不修改已有 Application。

## 版本边界

每条版本线分别配置 Flink 镜像、Session Deployment、SQL Gateway、运行时依赖、状态路径和资源配额。作业按目标运行时提交；2.2.x 作业不提交到 2.3.x Session，反之亦然。

内置 Standalone 保持单版本默认体验。多版本正式运行使用 Kubernetes Session 或 Kubernetes Application；Flink 2.3.0 在配套验收完成前不能创建为可用运行时。

## 使用流程

运行时配置可通过列表“更多 → 导出配置”下载 JSON，在目标工作空间点击“导入配置”载入。
导入后先检查表单并保存为新运行时，同名自动加副本后缀，不覆盖旧运行时、不启动集群、不迁移作业。
导出不含 kubeconfig、租户、运行状态或 Kubernetes 自动发现地址；Pod Template 默认不包含，可勾选携带。
Pod Template 及其他自定义文本可能含敏感信息，请检查文件后再分享。目标环境需另行配置 kubeconfig、PVC、Secret、节点及镜像访问。
文件采用版本化 JSON 格式，每次一个运行时，大小上限 1 MiB；导入沿用运行时表单及后端校验。

`make setup-default` 会在默认工作空间初始化 `k8s`（Application）和 `k8s-session`（Session）。
批任务 `k8s-sql-batch-demo` 默认使用 Session / SQL Gateway，运行前需确保 Gateway 就绪；流任务仍保留 Application。
初始化的 Session 专用于 `k8s-worker8`：JM 1 核 / 2 GiB，每个 TM 8 核 / 7 GiB、4 Slots；仅创建记录，不启动集群。Pod Template 通过 `kubernetes.io/hostname: k8s-worker8` 固定节点，容忍 `env=k8s-session:NoSchedule`，不再要求旧的 dev/dwd/dws/ads 标签。
新建默认运行时设置最大 3 个 TM（4 Slots/TM，共 12 Slots），含 JM/Gateway 合计请求 26 核 / 25 GiB。表单“最大 TaskManager 数量”留空时不限制；后端将数量乘以每 TM Slots 写入 Session 的 `slotmanager.number-of-slots.max`，用于当前统一规格批任务资源限制，不是任务排队。已有运行时不会自动加限，需停止、保存、重新启动才生效。部署前应检查节点 Allocatable、其他 Pod 请求和存储连通性。
当前 `make setup-default` 的示例 Session 以只读方式挂载 `flink-extra-jars-pvc` 到 `/opt/flink/lib/rayflow`，用于既有 2.2.1 演示环境。它不是跨版本共享依赖方案：正式新增版本线应使用该版本独立的镜像或不可变依赖包，并在目标命名空间单独准备所需存储。Application 仍只挂载状态 PVC，不强制依赖该示例 PVC。
初始化的 Session 默认勾选随 Session 启动 Gateway，预设请求 1 CPU / 2048 MiB、上限 2 CPU / 2048 MiB、堆 1024 MiB；初始化只写配置，不启动 Session 或 Gateway。此为 setup-default 的专用规格，不改变表单的通用默认值。
重复初始化保留已有 Application / Session 配置、已保存的 kubeconfig 和运行状态，只迁移闲置的旧模式批任务；运行中的旧 demo 需先正常结束，再执行初始化。
初始化集成测试：本地开发 Postgres 启动后执行 `node scripts/test_setup_default.mjs`，测试仅使用临时数据库。

1. 资源中心 → Flink 运行时 → 添加 → 部署模式选择 Kubernetes Session。
2. 配置已存在的 Namespace、具备 Flink 原生 Kubernetes 权限的 ServiceAccount、Flink 2.x 镜像、JM/TM 规格和 Slots、存储目录及 Kubernetes 凭据。
3. 保存只创建运行时记录，不创建集群。点击“启动 Session”，由已安装的 Flink Kubernetes Operator 创建不含 `spec.job` 的 FlinkDeployment。
4. 表单提供“随 Session 启动 SQL Gateway”，默认勾选以兼容已有运行时。取消后只启动 Session，REST 作业无需 Gateway；以后仍可在“操作 → 更多”中独立启动、检查或关闭 Gateway。勾选时启动配套 Deployment / Service，Gateway 使用独立 Pod。列表仅显示地址，检查结果反馈状态。SQL 可选择 REST（默认）或 SQL Gateway；JAR 使用 REST。
5. 停止单个作业只取消该 Flink Job，不销毁共享集群或 Gateway。停止运行时需要确认，且平台执行记录及 Flink REST 均确认无活跃作业。删除 FlinkDeployment 后 Kubernetes 通过 ownerReference 回收 Gateway Deployment、Pod 和 Service，Gateway 查询会话也会关闭。停止后等待资源清理，再编辑配置或删除未被作业引用的运行时记录。

## SQL Gateway

- 命名为 `rayflow-session-t{tenantId}-r{runtimeId}-sql-gateway`，例如运行时 6：`rayflow-session-t1-r6-sql-gateway`。一个 Session 配套一个 Gateway Pod，不是每个作业创建一个 Gateway。
- Gateway 默认请求 0.25 CPU / 1024 MiB，上限 0.5 CPU / 1024 MiB，Java 堆上限 512 MiB。勾选自动启动后可展开修改；已有运行时可通过“更多 → Gateway 资源配置”独立维护，无需停止 Session。关闭自动启动仍保留有效的自定义规格（包括导入配置）；隐藏的无效草稿不保存，也不会阻止保存其他 Session 设置。
- 保存资源配置不会立即更新 Pod。要生效，先关闭 Gateway，等待停止，再启动 Gateway；只更新 Gateway 容器资源和堆配置，JM/TM、镜像、调度和挂载保持不变。查询会话会中断，REST 提交不受影响。内存请求最少 256 MiB，JVM 堆最少 64 MiB，并预留至少 128 MiB 非堆空间；这是校验下限，不是复杂 SQL 的容量建议。
- 复用运行时镜像、ServiceAccount、Pod Template 的调度、卷、init containers 及 `flink-main-container` 的环境变量和挂载，不复制其他 sidecar；挂载 Operator 生成的 Flink ConfigMap，复用连接器和存储配置。Gateway 镜像需包含 `/opt/flink/bin/sql-gateway.sh`、SQL Gateway JAR 及所需连接器。
- Gateway 可能与 JM/TM 位于不同节点，共享 PVC 必须支持相应的多 Pod / 多节点访问方式；不能假定任意 ReadWriteOnce 卷都可以跨节点挂载。
- 已运行的旧 Session 不自动改变。列表右侧“操作 → 更多（三个点）”提供操作，Gateway 列仅显示地址。所有已配置 Gateway 地址的运行时（包括 Standalone、平台内置运行时）均提供“检查 SQL Gateway”，仅探测 Gateway 并更新其状态，不探测或覆盖 Flink REST 状态；检查会创建并关闭临时 Gateway 会话，不提交 SQL 或取消作业。尚未发现 Gateway 地址时，可通过“检查 Session 状态”或“测试连接”查看启动受阻原因。“启动 SQL Gateway”创建缺失资源；异常时可“补齐 Gateway 资源”，仅创建缺失资源，不重启或覆盖已有 Pod / JobManager。启停和资源管理仅适用于托管的 K8s Session，资源不足不能靠重复启动解决，也不能接管同名外部资源或其他 Session UID 的资源。
- Gateway 未就绪时拒绝 SQL_GATEWAY 作业提交，但健康的 Session 仍可使用 REST。停止后 Gateway 会话和临时 Catalog 不持久化，作业 SQL 应包含所需初始化语句。
- 支持“关闭 SQL Gateway”：仅把独立 Gateway Deployment 缩容为 0，保留 Service、配置和卷引用，不停止 JM/TM、不调用作业取消接口，REST 提交继续可用。会断开查询会话并可能中断预览/查询，关闭前需停止外部客户端继续提交；RayFlow 提交中的作业会阻止关闭。再次点击“启动 SQL Gateway”恢复为 1 个副本。检查或补齐资源不会恢复主动关闭的 Gateway；整个 Session 重建时根据保存的“随 Session 启动 SQL Gateway”选项决定是否部署。
- 独立启停需要 `deployments/scale` 的读取和更新权限，以及 Deployments 的 patch/update 权限以应用资源配置。关闭后保留 Service/NodePort，但不再有 Gateway Pod 占用 CPU/内存；停止整个 Session 时仍随 CR 回收全部 Gateway 资源。
- 迁移原 Standalone SQL 作业时选择 `Kubernetes Session`、对应运行时和 `SQL Gateway`，保留 SQL 内容并检查连接器、网络、路径及存储兼容性；不会自动迁移或停止旧作业。Paimon Catalog 预览仍沿用内置运行时选择逻辑，不自动切换。
- 后端 Kubernetes 凭据额外需要目标命名空间的 Deployments / Services 读取和创建权限；读取 Pods 可展示调度失败、镜像拉取和容器崩溃原因，无 Pod 读取权限时退回 Deployment 条件。Gateway 使用与 Session 相同的服务暴露类型，具有独立的 NodePort / LoadBalancer 地址；未配置认证，不得暴露到公网，应使用私网和网络访问控制。
- 实现依据：[Flink 2.2 SQL Gateway 启动脚本](https://github.com/apache/flink/blob/release-2.2/flink-table/flink-sql-gateway/bin/sql-gateway.sh)、[Flink 2.2 Kubernetes 配置挂载](https://github.com/apache/flink/blob/release-2.2/flink-kubernetes/src/main/java/org/apache/flink/kubernetes/kubeclient/decorators/FlinkConfMountDecorator.java)。

## 网络、镜像和存储

- ClusterIP 要求 RayFlow 后端能解析、访问 Kubernetes Service DNS。
- Session 表单默认 NodePort，自动使用 kubeconfig API Server 主机和分配的 REST NodePort；该主机必须能访问 NodePort。双网卡环境也沿用 kubeconfig，不自动切换网段。API Server 若是专用代理或不承载 NodePort，应使用后端可达的 LoadBalancer 或 ClusterIP，不能把 API 可达等同于 Flink REST 可达。

- Gateway 为 `RUNNING` 时显示“检查 SQL Gateway”和“关闭 SQL Gateway”；为 `STOPPED` 或 `NOT_CONFIGURED` 时显示“启动 SQL Gateway”。启动入口要求 Session 为 `RUNNING`；Session 启动中或异常时仍允许关闭已存在的 Gateway。挂载诊断可额外授予目标命名空间 Events 的读取权限，按 Pod UID 查询 `FailedMount` / `FailedAttachVolume` / `FailedMapVolume`；缺少该权限时仍保留 Pod / Deployment 状态检查。
- 镜像需要自行提供所需文件系统插件。作业附加依赖复用 REST 提交路径；S3 配置复用现有制品存储的 Kubernetes endpoint。私有镜像通过 Pod Template / ServiceAccount 的 imagePullSecrets 配置拉取凭据。
- Checkpoint / Savepoint 目录作为共享运行时默认值。需要持久化状态时使用集群可访问的持久存储，不能依赖容器本地目录。此版本未自动配置 Kubernetes HA，不能承诺 JobManager 故障后作业自动恢复。
- Session 作业高级配置不能覆盖 JM/TM 资源及 Slots；保存和提交版本快照时均校验。作业仍可自定义 Checkpoint / Savepoint 目录。切换到 Session 时不继承 Application 的作业级资源规格。

## 安全边界与验证

- 资源名称绑定租户和运行时 ID，操作前核对所有权标签，并拒绝包含 Application job 的同名资源。
- 重复启动不覆盖已有集群；停止不调用 Application 的作业资源清理；平台提交与运行时停止通过运行时行锁串行化。
- REST 不可达或状态不明时拒绝停止，包括启动失败但无法排除已有作业的情况。必须先修复连接并检查，不能通过重复点击绕过保护。
- 使用 Flink UI 或其他外部客户端直接提交的作业会被 REST 停止检查识别，但外部客户端不参与平台行锁，应避免在停止检查期间从外部提交。
- 本地验证覆盖模式兼容、表单往返、Session manifest 和停止保护。2026-09-14 已在获授权的新建 Session 上完成 SQL 批任务实测：`k8s-sql-batch-demo` 的 Source 输出与 Sink 接收均为 10,000 行，Flink / RayFlow 均为 `FINISHED`，Flink 执行耗时约 28 秒；作业完成后共享 Session 保持运行。此次实测未覆盖 JAR 作业、故障恢复和集群释放，也未取消其他作业。
