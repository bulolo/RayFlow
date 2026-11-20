# 开发运维

开发运维是 RayFlow 的核心页面，用于完成 Flink SQL/JAR 作业从研发到运行管理的闭环。

![开发作业编辑器](/screenshots/1.png)

## 页面模式

| 模式 | 地址 | 说明 |
| --- | --- | --- |
| 开发视图 | `/development?view=develop` | 管理作业目录、编辑 SQL/JAR 参数、变量、校验、格式化、预览和提交。 |
| 运维视图 | `/development?view=ops` | 查看运行状态、Flink Job ID、启动、取消、删除、筛选和 Flink UI 跳转。 |

具体作业可直达：

```text
/development?view=develop&jobId=123
```

## 草稿、发布与运行

作业编辑器保存的是当前草稿。首次保存后状态为未发布；已发布作业再次修改后会标记为存在未发布变更。

- “调试运行草稿”直接使用当前已保存定义，适合 Standalone SQL/JAR 联调，不要求先发布。
- “发布”生成不可变版本快照；SQL/JAR 定义、告警关联、依赖和运行配置会固化在版本中。Standalone 在每次运行时解析 `${variable}`；K8s SQL 会在发布构建镜像时解析并写入镜像，因此变量变更后需要重新发布。
- “启动”默认运行最新发布版本。即使编辑器还有未发布修改，也不会把这些修改带入正式运行。
- 历史版本可以单独启动，也可从已完成的 Savepoint/Checkpoint 恢复；恢复启动不会改写当前草稿。
- K8s Application 不支持草稿调试，必须先发布并等待作业镜像构建成功。

导入作业只创建新草稿，不携带来源环境的发布版本、镜像、运行状态、Savepoint、执行记录或日志；在目标环境检查运行时和依赖后重新发布。

## SQL 作业

SQL 作业支持：

- Flink SQL 编辑器。
- `${variable}` 变量替换。
- SQL 校验与格式化。
- 查询预览。
- SQL REST Runner 提交。
- SQL Gateway 提交。
- 依赖 JAR 选择。
- Flink 配置覆盖。

SQL 编辑器对 Paimon DDL、ROW/ARRAY 类型和 `${var}` 变量做了兼容处理，减少默认 SQL 解析器产生的误报。

## JAR 作业

JAR 作业推荐使用资源中心上传的 JAR 资源。

流程：

1. 在资源中心上传 JAR。
2. 在作业配置里选择 JAR 资源。
3. 配置 Main Class、programArgs、并行度和可选 Savepoint。
4. 保存后调试草稿，或发布版本后正式启动。
5. Standalone 模式下，RayFlow 下载 S3 JAR、上传到 Flink JobManager 并调用 `/jars/:jarid/run`。

## SQL REST Runner

SQL REST 模式通过 `rayflow-flink-sql-runner` 执行 SQL。

执行流程：

1. RayFlow 解析变量并处理 SQL。
2. 上传 SQL Runner JAR 到 Flink JobManager。
3. 调用 Flink REST `/jars/:jarid/run`。
4. SQL Runner 执行 `SET`、DDL 和 `INSERT`。
5. Flink 返回 Job ID 后，RayFlow 记录运行状态。

SQL REST 作业必须包含至少一个可提交的写入语句。

## SQL Gateway

SQL Gateway 模式适合使用 Flink 官方 SQL Gateway 会话能力：

1. 打开 SQL Gateway Session。
2. 对依赖 JAR 执行 `ADD JAR 's3://...'`。
3. 执行 `SET`、DDL 和 DML。
4. 从操作结果读取 Flink Job ID。

Paimon 数据预览也依赖 SQL Gateway。

## Kubernetes Application

K8s Application 的发布与运行是两步流程：

1. 发布版本时，Worker 从对象存储下载并校验 JAR，把版本快照对应的依赖写入独立 OCI 镜像并推送到工作空间镜像仓库。
2. 镜像发布成功后，正式启动会创建 `FlinkDeployment`；后端持续同步 Operator 状态、Job ID、Pod 诊断和终态。

镜像构建失败时先查看版本卡片中的构建日志，并检查 Worker、Registry 凭据和对象存储。作业提交后可触发 Savepoint、取消或恢复关联；目标集群仍需预先具备 Operator、Namespace、ServiceAccount、RBAC、存储和镜像拉取能力。

## 运行状态

运维视图展示作业运行状态、Flink Job ID、最近启动时间和操作入口。

![开发运维视图](/screenshots/2.png)

状态同步依赖 Flink REST API。对于批任务，RayFlow 会根据 Flink 作业状态判断是否完成；对于调度编排，后端会等待当前节点完成后再启动下游节点。

## 失败处理

如果 Flink 提交失败或任务运行失败：

- 开发运维页面会展示提交错误。
- 后端会为草稿调试、正式版本和历史版本分别记录执行状态、阶段和错误信息。
- 任务调度中，节点失败会使工作流进入失败或按重试策略重试。
- 对象存储、Paimon、依赖 JAR 等运行时错误应通过 Flink 日志定位。

RayFlow 不在提交前强制探测所有 S3/Paimon endpoint，避免把作业运行环境诊断做得过重；运行失败时应能从日志看到真实原因。

## Kubernetes 运行时高级 Flink 配置

在运行时的“高级 Flink 配置”逐行添加配置项，或切换 JSON 填写对象，值支持字符串、数字和布尔值。Session 在共享集群启动时应用；需先停止 Session，再编辑并重新启动。Application 在新部署时继承运行时默认值，作业同名配置优先，已有作业需重新部署。

JM/TM 总内存、CPU、Slots、存储目录等使用专用字段，不能在运行时高级配置中重复设置。保存时校验 JM 内存分项，Application 提交时按作业最终 JM 内存再次校验。以下配置需将 JM 总内存设置为 `6Gi`：

```json
{
  "jobmanager.memory.heap.size": "4096m",
  "jobmanager.memory.off-heap.size": "512m",
  "jobmanager.memory.jvm-metaspace.size": "512m",
  "jobmanager.memory.jvm-overhead.min": "1024m",
  "jobmanager.memory.jvm-overhead.max": "1024m"
}
```

清空输入框或填写 `{}` 可清除默认配置。运行时导入导出包含高级配置，请勿在其中存储明文凭据。Standalone 集群不使用此入口。

超级管理员查看运行时列表或详情时可查看已保存的 Kube Config 明文，其他用户仍显示脱敏值。导出 Kubernetes 运行时时，可按需勾选“包含 Kube Config”，默认不勾选；该选项仅限工作空间管理员导出工作空间自己的运行时。文件包含已保存的明文配置，导入后会重新加密保存；若保存的是路径，仅导出路径，目标环境需另行准备对应文件。平台运行时凭据不通过此入口导出。
