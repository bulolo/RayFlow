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
- 不采用 `FLINK_HOME` 模型；未来即使支持 Flink `2.1.x` / `2.2.x` 双线，也不依赖 `FLINK_HOME`。

### 当前已落地

- Flink Runtime 已抽象为独立资源。
- 已支持 Standalone Session 运行时接入、版本探测、状态检测、SQL Gateway 健康检测。
- 已支持 Kubernetes Application Runtime 配置与 K8s 连通性检测。
- 已支持三条提交路径：
  - JAR -> Flink REST
  - SQL -> SQL Gateway
  - SQL -> REST + SQL Runner
- 已支持作业级依赖：
  - REST 路径通过 `classpaths`
  - SQL Gateway 路径通过 `ADD JAR`
- 已支持 Flink JAR 资源中心。
- 已支持 Savepoint 触发、Savepoint 记录、Checkpoint 当前状态查询。
- 已支持 K8s Operator Application 第一阶段闭环：
  - 发布镜像
  - 创建 `FlinkDeployment`
  - 基础状态同步
  - 删除 `FlinkDeployment` 作为 cancel

### 当前未完成

- K8s Application 事件、诊断日志、savepoint upgrade、suspend/restart、统一状态视图。
- 镜像治理：digest 展示、构建失败重试、发布前校验、构建日志治理。
- Checkpoint / Savepoint 的历史化、诊断化、告警化。
- 平台托管 runtime 级依赖自动分发到外部 runtime。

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
