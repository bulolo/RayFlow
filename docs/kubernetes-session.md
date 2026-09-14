# Kubernetes Session

部署模式统一为 Standalone Session、Kubernetes Session、Kubernetes Application。新增 Session 不迁移、不替换已有运行时，不修改现有 Application 的创建和清理逻辑。

## 使用流程

1. 资源中心 → Flink 运行时 → 添加 → 部署模式选择 Kubernetes Session。
2. 配置已存在的 Namespace、具备 Flink 原生 Kubernetes 权限的 ServiceAccount、Flink 2.x 镜像、JM/TM 规格和 Slots、存储目录及 Kubernetes 凭据。
3. 保存只创建运行时记录，不创建集群。点击“启动 Session”，由已安装的 Flink Kubernetes Operator 创建不含 `spec.job` 的 FlinkDeployment。
4. 页面自动检查启动/停止及不可达的运行时，短暂异常后会重试。提交前也会在运行时行锁内重新探测状态和 REST 地址，不依赖页面是否保持打开。状态为健康后，新建作业选择 Kubernetes Session 和对应运行时，通过 REST 提交 SQL / JAR；SQL 复用 RayFlow SQL Runner，不需要 SQL Gateway。
5. 停止单个作业只取消该 Flink Job，不销毁共享集群。停止运行时需要确认，且平台执行记录及 Flink REST 均确认无活跃作业。停止后等待资源清理，再编辑配置或删除未被作业引用的运行时记录。

## 网络、镜像和存储

- ClusterIP 要求 RayFlow 后端能解析、访问 Kubernetes Service DNS。
- Session 表单默认 NodePort，自动使用 kubeconfig API Server 主机和分配的 REST NodePort；该主机必须能访问 NodePort。API Server 若是专用代理或不承载 NodePort，应使用后端可达的 LoadBalancer 或 ClusterIP，不能把 API 可达等同于 Flink REST 可达。
- 镜像需要自行提供所需文件系统插件。作业附加依赖复用 REST 提交路径；S3 配置复用现有制品存储的 Kubernetes endpoint。私有镜像通过 Pod Template / ServiceAccount 的 imagePullSecrets 配置拉取凭据。
- Checkpoint / Savepoint 目录作为共享运行时默认值。需要持久化状态时使用集群可访问的持久存储，不能依赖容器本地目录。此版本未自动配置 Kubernetes HA，不能承诺 JobManager 故障后作业自动恢复。
- Session 作业高级配置不能覆盖 JM/TM 资源及 Slots；保存和提交版本快照时均校验。作业仍可自定义 Checkpoint / Savepoint 目录。切换到 Session 时不继承 Application 的作业级资源规格。

## 安全边界与验证

- 资源名称绑定租户和运行时 ID，操作前核对所有权标签，并拒绝包含 Application job 的同名资源。
- 重复启动不覆盖已有集群；停止不调用 Application 的作业资源清理；平台提交与运行时停止通过运行时行锁串行化。
- REST 不可达或状态不明时拒绝停止，包括启动失败但无法排除已有作业的情况。必须先修复连接并检查，不能通过重复点击绕过保护。
- 使用 Flink UI 或其他外部客户端直接提交的作业会被 REST 停止检查识别，但外部客户端不参与平台行锁，应避免在停止检查期间从外部提交。
- 本地验证覆盖模式兼容、表单往返、Session manifest 和停止保护；真实集群创建、提交和释放需在获授权的隔离测试运行时验收，未对已有线上集群执行部署或取消操作。
