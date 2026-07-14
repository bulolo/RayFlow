# Flink Runtime 规划

## 目标

这份文档只回答四个问题：

- RayFlow 当前支持什么。
- RayFlow 接下来重点做什么。
- RayFlow 明确不做什么。
- 多版本能力未来应该怎么演进。

RayFlow 的定位不是 StreamPark 式多版本发行包管理平台，而是面向 Flink 作业开发、提交、运维和编排的控制面。

## 当前判断

### 产品边界

- 当前主线只面向 Flink `2.x`。
- 当前默认内置版本是 Flink `2.2.1`。
- 当前主闭环仍然是 Standalone Session。
- K8s Application 已完成第一阶段提交闭环，但高级治理还不完整。
- RayFlow 后端不依赖本机 `FLINK_HOME` 环境变量；部署文档中的 `<FLINK_HOME>` 仅表示目标 Flink 集群的安装根目录。

### 当前已落地

- Flink Runtime 已抽象为独立资源。
- 已支持 Standalone Session 运行时接入、版本探测、状态检测、SQL Gateway 健康检测。
- 已支持 Kubernetes Application Runtime 配置与 K8s 连通性检测。
- 已支持三条提交路径：
  - JAR -> Flink REST
  - SQL -> SQL Gateway
  - SQL -> REST + SQL Runner
- 已支持作业级依赖：
  - REST 路径通过 `pipeline.jars`
  - SQL Gateway 路径通过 `ADD JAR`
- 已支持 Flink JAR 资源中心。
- 已支持 Savepoint 触发、Savepoint 记录、Checkpoint 当前状态查询。
- 已支持 K8s Operator Application 第一阶段闭环：
  - 发布镜像
  - 创建 `FlinkDeployment`
  - 基础状态同步
  - 删除 `FlinkDeployment` 作为 cancel
  - 执行记录入口查询 K8s 诊断：Operator 状态、Pod、Event、JobManager 日志、Manifest

### 当前未完成

- K8s Application 诊断历史化、诊断告警化、savepoint upgrade、suspend/restart、统一状态视图。
- 镜像治理：digest 展示、构建失败重试、发布前校验、构建日志治理。
- Checkpoint / Savepoint 的历史化、诊断化、告警化。
- 平台托管 runtime 级依赖自动分发到外部 runtime。

## K8s Application 下一步治理拆解

K8s Application 不能只停留在“能创建 `FlinkDeployment`”。下一阶段目标是让用户清楚知道：

- 发布版本是否正在构建镜像、构建到了哪一步、失败原因是什么。
- `FlinkDeployment` 是否创建成功，Operator 当前 reconciliation 状态是什么。
- JobManager / TaskManager Pod 是否正常，失败时能看到 Kubernetes Event 和关键容器日志。
- 取消、重启、挂起、Savepoint 升级分别是什么语义，最终状态如何回写执行记录。
- 当前作业运行使用的是哪个发布版本、镜像 digest、Flink 版本线和资源规格。

### P0：诊断闭环

P0 目标是把“失败但看不到原因”的问题彻底消掉。

- 后端增加 K8s Application 诊断查询能力：读取 `FlinkDeployment.status`、相关 Pod、Kubernetes Event、JobManager 最近日志。
- 执行记录增加 K8s 诊断摘要：状态、最后一次 reconciliation error、关联 Pod 状态、镜像拉取错误、主类缺失、资源不足等。
- 前端执行记录增加“诊断”入口：统一展示 Operator 状态、事件、日志和当前 Manifest 摘要。
- 状态映射继续保持保守：Operator 明确失败、镜像拉取失败、Pod CrashLoop、主类异常才标记 `FAILED`；人工删除 `FlinkDeployment` 继续标记 `CANCELED`。

### P1：发布与镜像治理

P1 目标是把“发布版本”和“可运行镜像”绑定清楚。

- 发布版本展示镜像构建状态：`PENDING` / `BUILDING` / `PUBLISHED` / `FAILED`。
- 构建日志长期保留，失败可重试，不依赖用户反复刷新页面感知状态。
- 发布版本记录镜像 digest，并在运行时优先展示 digest，避免同 tag 覆盖造成不可追溯。
- 发布前校验镜像仓库配置、Worker 可用性、主 JAR 可读取性、K8s 运行时可用性。
- K8s 运行调试只运行已发布且镜像构建完成的版本，界面文案继续使用“运行调试 · 版本”。

### P2：资源规格与运行治理

P2 目标是让 K8s Application 能在生产环境稳定运行，而不是固定默认值。

- 作业级配置增加 JobManager / TaskManager CPU、内存、Task Slot、并行度的可视化配置。
- Runtime 级配置保留默认资源模板，作业未配置时继承 Runtime 默认值。
- 支持 Restart Strategy、Checkpoint、Savepoint 路径、升级模式的可视化配置。
- 支持挂起 / 恢复 / 重启，分别映射到 `spec.job.state` 和 Operator 推荐的 upgrade 流程。
- Savepoint upgrade 走显式动作，不把普通运行和状态迁移混在一起。

### P3：运行时事件与运维视图

P3 目标是让运维视图可以直接回答“现在这条 K8s 作业怎么了”。

- 运维列表补充 K8s Application 状态摘要：发布版本、镜像状态、Operator 状态、Pod Ready 情况。
- 作业详情增加 Manifest 预览和最近事件时间线。
- Checkpoint / Savepoint 历史化，失败原因进入执行记录和告警。
- 告警规则支持 K8s 专属事件：镜像拉取失败、Pod 重启、Operator reconciliation 失败、Checkpoint 连续失败。

### P4：Profile 化

P4 目标是把 Flink minor line、SQL Runner、镜像和依赖统一治理。

- 引入 Runtime Profile：例如 `flink-2.2`、`flink-2.1`。
- Runtime 绑定 Profile；发布版本绑定 Profile 快照。
- SQL Runner 镜像、Paimon / Kafka / CDC 依赖、基础镜像全部挂在 Profile 下。
- 发布前按 Profile 做兼容性校验，避免 Flink、Paimon、CDC 版本错配。

## K8s Application 落地顺序

建议按照以下顺序推进，避免先做高级操作但基础诊断仍然缺失：

1. 先做诊断接口和执行记录诊断面板。
2. 再完善发布版本镜像状态、构建日志、失败重试和 digest 展示。
3. 再补 JobManager / TaskManager 资源规格、Runtime 默认模板和作业级覆盖。
4. 再做 suspend / restart / savepoint upgrade。
5. 最后引入 Runtime Profile，开始受控多版本治理。

## 核心方向

### 1. Runtime 方向

RayFlow 继续保持两类 Runtime：

- `standalone-session`
- `kubernetes-application`

其中：

- `standalone-session` 仍是当前主闭环。
- `kubernetes-application` 只表示 Flink Kubernetes Operator Application。
- 不在产品侧引入 Native Application 提交模式。

### 2. 提交方向

RayFlow 继续坚持远端 Runtime 提交模型：

```text
RayFlow -> Flink REST / SQL Gateway / Kubernetes Operator -> existing runtime
```

这意味着：

- RayFlow 自己不持有多套 Flink 发行目录。
- RayFlow 不本地执行 `flink run` 或 `flink run-application`。
- RayFlow 不依赖 `FLINK_HOME`。

### 3. K8s 方向

K8s Application 的长期方向是作业镜像优先，而不是平台侧拼命令或挂载 runner jar。

目标模型：

```text
RayFlow -> build/select image -> FlinkDeployment
```

当前已经打通第一阶段，后续重点补治理，不再回退去做平台侧 CLI 模型。

### 4. 依赖方向

依赖继续分两层处理：

- 作业级依赖：通过 JAR 资源中心绑定到作业。
- runtime 级依赖：通过托管目录或镜像进入 Flink runtime classpath。

原则：

- JAR 资源继续统一走对象存储。
- runtime 级依赖不直接混入用户作业依赖模型。
- K8s Application 优先通过镜像内依赖解决 runtime classpath 问题。

## 多版本方向

### 当前策略

- 保持 Flink `2.x only`。
- 产品层面不宣称“多版本平台”。
- 当前发布版本默认只绑定一条 Flink minor line。
- 短期只允许内部预留 `2.1.x` / `2.2.x` 双线能力，不在交互层扩散为“任意版本自由选择”。

### 为什么不做 `FLINK_HOME`

`FLINK_HOME` 适合这样的平台模型：

```text
platform -> local flink cli/lib/conf/bin -> submit
```

RayFlow 不是这条路线。

RayFlow 即使未来支持 `2.1.x` / `2.2.x`，真正要管理的也是：

- Runtime 对应版本线
- SQL Runner artifact
- Paimon / Kafka / CDC 等兼容依赖
- 基础镜像
- 提交前兼容性校验

所以 RayFlow 需要的是 Profile 模型，不是 `FLINK_HOME`。

### 中期策略

如果确实出现双版本运行时需求，引入 `Runtime Profile`：

- Profile 表示一条完整的 Flink minor line。
- Runtime 绑定 Profile。
- 作业发布版本绑定 Profile。
- SQL Runner、托管依赖、基础镜像、兼容规则都挂到 Profile。

目标不是做无限制多版本矩阵，而是做受控双版本支持。

## 阶段路线

### 短期

- 把 Standalone 闭环继续做稳。
- 把 K8s Application 从“可提交”补到“可治理”。
- 保持 Flink `2.x only`。
- 不引入 `FLINK_HOME`。

### 中期

- 引入 Runtime Profile 抽象。
- 先支持受控的 `2.1.x` / `2.2.x` 双 minor line。
- 让 SQL Runner、镜像、依赖、校验统一跟随 Profile。

### 长期

- 以 Profile 为边界演进多版本能力。
- 继续保持远端 Runtime / Operator 提交模型。
- 不向 StreamPark 式本地多发行包管理演进，除非产品定位发生变化。

## 明确不做

- 不支持 Flink `1.x`。
- 不做 `FLINK_HOME` 管理。
- 不做 Yarn。
- 不做平台侧本地 Flink CLI 提交。
- 不做“一个作业天然兼容所有 Flink 版本”的假设。

## 结论

RayFlow 的 Runtime 路线应该保持克制：

- Standalone 继续做稳。
- K8s Operator 继续做深。
- 多版本能力通过 Profile 演进。
- 不引入 `FLINK_HOME`，不走 StreamPark 路线。
