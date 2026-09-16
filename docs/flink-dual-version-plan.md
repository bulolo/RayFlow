# Flink 2.2.x / 2.3.x 双版本线支持实施方案

> 1.3.7 已改为网页管理 S3 依赖，并移除本地准备命令和 `custom-lib` 挂载。当前实现以 [依赖管理说明](flink-dependency-management.md) 为准；下文旧命令仅为历史调研或规划记录。


> 状态：设计方案，尚未实施。本文描述拟改造行为，不能视为现有功能说明。
> 编写日期：2026-09-16。
> 范围：同一个 RayFlow 同时管理 Flink 2.2.x 和 2.3.x，首批基线为 2.2.1 / 2.3.0，包括 Makefile 下载、检查、构建、初始化和部署链路。
> 本次仅新增方案文档，不修改业务代码、Makefile、数据库或运行环境。

## 1. 目标与约束

目标是让两套运行时长期并存，作业根据所选运行时使用正确的 Runner、镜像和依赖，不通过修改全局版本来回切换。

- 保留 2.2.1 作为默认版本，新增 2.3.0。
- 覆盖 Standalone Session、Kubernetes Session、Kubernetes Application。
- 覆盖 JAR REST 提交、SQL Gateway、SQL Runner REST 提交、SQL 预览和作业镜像构建。
- 两个版本分别编译 SQL Runner，分别保存依赖和构建产物。
- 发布版本保存完整运行资产快照；重试构建和重跑不得隐式采用新版本资产。
- 下载、检查某个版本不得修改另一个版本的文件、资源记录或运行配置。
- 不引入本地 Flink CLI 或 `FLINK_HOME` 发行包管理。
- 按 2.2.x / 2.3.x 组织 Profile 和适配能力，首批基线是 2.2.1 / 2.3.0。patch 升级复用同版本线的适配与依赖规则，经过增量验证后登记，不必创建新的版本线；未知 patch 不自动宣称已验证。

Paimon、Kafka、各类 CDC 以独立能力验收。双版本是确定目标，但 2.3.0 的完整连接器矩阵尚待验证；基础提交通过不能代替连接器兼容性通过。

## 2. 当前实现与缺口

以下结论来自代码检查，不代表已经执行过运行时兼容测试。

| 位置 | 当前行为 | 双版本改造要求 |
| --- | --- | --- |
| `backend/pom.xml` | `flink.version=2.2.1`；Paimon artifactId 固定为 `paimon-flink-2.2` | Runner 分别编译；评估后端自身的 Paimon 依赖边界 |
| `flink-runtime-manifest.properties` | 一套全局 Flink、Paimon、Kafka、CDC 版本 | 改为可选择的不可变 Profile 修订 |
| `FlinkClusterRuntimePolicy` | 版本只检查 `startsWith("2.")`；镜像识别失败回退 2.2.1 | 精确匹配 Profile；版本未知时明确报错 |
| `SqlRunnerJarResolver` | 全局 Runner 路径，或按修改时间查找最新 JAR | 按 Profile 和修订精确查找，不允许跨版本回退 |
| `RestFlinkJobSubmitter` / `FlinkSqlPreviewService` | 调用无参数 `resolve()` | 传递目标 Profile |
| `FlinkJobImagePublisher` | 全局 Runner；版本、镜像分别从运行时读取 | 一次解析并冻结构建上下文，使用同一份快照 |
| `JobVersionService` | 发布快照以 `JobResponse` 为载体，未冻结完整运行资产 | 单独持久化版本化的运行资产快照 |
| `JobDependencyValidator` | 基础兼容范围检查已有；Paimon Action 仍依赖全局内置常量 | 依赖要求由 Profile 提供，包含主 JAR 和附加依赖 |
| `K8sOperatorJobPolicy` / `K8sOperatorPreflightService` | 自动转换 `2.3.0 → v2_3`，已有 CRD 检查 | 复用现有逻辑，补两版本回归 |
| 前端运行时表单 / Helm / 初始化脚本 | 多处 2.2.1 默认值和全局版本配置 | 默认值由 Profile 接口提供，部署参数显式绑定 Profile |

项目原有 [Runtime 规划](flink-runtime-roadmap.md) 已提出 Profile 方向，但其中双线示例是 2.1 / 2.2，部分功能描述也早于现有 K8s Session 实现。此次需求以本文明确的 2.2.1 / 2.3.0 双线范围为准；实施时同步更新原规划。

## 3. Profile 模型与单一配置来源

### 3.1 标识与修订

采用 `profileId + revision` 标识一套不可变资产：

| 字段 | 2.2 Profile | 2.3 Profile |
| --- | --- | --- |
| `profileId` | `flink-2.2` | `flink-2.3` |
| `revision` | `r1` | `r1` |
| `flinkVersion` | `2.2.1` | `2.3.0` |
| `flinkLine` | `2.2` | `2.3` |
| `operatorFlinkVersion` | `v2_2` | `v2_3` |
| Runner | 2.2.1 编译产物及 SHA-256 | 2.3.0 编译产物及 SHA-256 |
| 基础镜像 | 固定 tag，发布时锁定 digest | 固定 tag，发布时锁定 digest |
| 依赖清单 | 现有组合重新核验后登记 | 待确定实际存在且兼容的组合 |

同一 Profile 允许登记多个精确 patch 版本，维护 `defaultFlinkVersion` 与 `validatedFlinkVersions`；后者只能填写有验证记录的版本。运行时和发布快照始终保存实际精确版本。上述表格中的 `flinkVersion` 表示首批基线。

新增 patch 的流程：检查发布变更 → 复用现有依赖及 Runner 做兼容回归 → 验证提交、预览、连接器与状态恢复 → 登记验证结果和镜像 digest。只有出现 API / 依赖不兼容时才新增版本专属 Runner 或依赖覆盖；Runner 选择仍使用明确映射，不凭 minor 相同盲目回退。已发布资产变更则新增修订，历史作业不自动跟随默认 patch 更新。

前端以 `2.2.x` / `2.3.x` 为版本线入口，展示默认基线、适配目标及已验证 patch。`x` 是分组，不是任意补丁都兼容的保证。

修订包含精确依赖坐标、下载路径、校验和、加载位置、能力状态和验证记录。修改 Runner、基础镜像或任一依赖需要新增修订，禁止原地覆盖已发布修订。

Profile 能力分别使用 `UNVERIFIED / VERIFIED / UNAVAILABLE`：`jar`、`sql-runner`、`sql-gateway`、`preview`、`paimon`、`kafka`、`cdc-mysql`、`cdc-postgres`、`cdc-mongodb`、`cdc-sqlserver`。未知能力不能作为已支持能力展示。SQL 包含自定义 Connector/UDF 时仍需实际验证，不能仅靠 SQL 文本分析承诺完整兼容。

### 3.2 配置文件组织（拟新增）

```text
backend/rayflow-server/src/main/resources/
  flink-runtime-profiles.properties          # 默认 Profile、可用 Profile 修订索引
  flink-runtime-profiles/
    flink-2.2/r1.properties                  # 精确版本、Runner、镜像、能力、依赖坐标
    flink-2.3/r1.properties
```

第一阶段采用 Git 管理的固定 Profile，不建设可编辑 Profile 后台。Java 和脚本使用同一组文件，不能各自维护默认依赖版本。

示意字段如下，具体校验和与镜像 digest 必须由实际产物核验填写：

```properties
profile.id=flink-2.3
profile.revision=r1
flink.version=2.3.0
flink.line=2.3
operator.flink-version=v2_3
runner.filename=rayflow-flink-sql-runner-flink-2.3.0.jar
capability.sql-runner=UNVERIFIED
capability.paimon=UNVERIFIED
capability.kafka=UNVERIFIED
capability.cdc-mysql=UNVERIFIED
```

这是结构示例，不是可启用的完整 Profile。完整格式还须包含 Runner 校验和、镜像引用及依赖条目；缺少必填项时配置检查失败。依赖条目明确 `groupId/artifactId/version/sha256/loadTarget/pluginDirectory/capability`，不拼接猜测版本后缀。

旧 `flink-runtime-manifest.properties` 在过渡期仅作为默认 2.2 Profile 的兼容输出，由脚本生成并检查一致性，不再手工维护两份配置。新代码直接读取 Profile。

## 4. 运行时与作业行为

### 4.1 运行时绑定

- Standalone：探测 JobManager 精确版本，匹配 Profile；用户确认使用对应修订。
- Kubernetes Session / Application：选择 Profile 和基础镜像。镜像 tag 可辅助识别，但不能证明镜像内实际版本。
- 自定义 tag、digest 镜像必须显式声明版本；Session 启动后复核实际版本，Application 构建/预检核验基础镜像版本。
- Gateway 与对应集群绑定；探测能力允许时核对 Gateway 版本，无法可靠探测时记录待验证状态并通过该运行时的 SQL 验证任务确认，不能把 HTTP 健康检查当成版本一致证据。
- 同一运行时绑定一套 Profile 修订。被发布版本引用后禁止跨 Flink 版本修改，迁移通过新建运行时完成。
- `RUNTIME_MANAGED` 只表示依赖由运行时提供，不自动证明这些依赖匹配 Profile；需要记录镜像/依赖清单指纹及验收结果。

前端展示版本、Profile、修订、可用能力和缺失产物；作业选择运行时后继承 Profile，不额外维护一个可冲突的作业版本选择框。

### 4.2 Runner 选择

新增 `FlinkRuntimeProfileRegistry` 统一负责配置解析、按 minor 匹配 Profile、检查精确 patch 的验证登记、修订查找和能力检查。将 Runner 接口调整为类似：

```java
File resolve(RuntimeProfileSnapshot profile);
```

解析顺序：当前快照指定的精确路径或产物 URI → 校验 SHA-256 和 JAR 内构建元数据 → 返回产物。找不到或校验失败立即报错。

不得选择“目录最新文件”，不得用全局 Runner 补位，不得将 2.2 Runner 自动提交到 2.3。旧的 `RAYFLOW_FLINK_SQL_RUNNER_JAR` 只允许显式映射到默认 2.2 Profile，且需要元数据或已核验校验和证明归属。

REST SQL 提交、REST SQL 预览及 K8s SQL 镜像构建统一走此接口。Gateway SQL 提交由远端 Gateway 解析执行，但依赖和能力校验仍按该运行时 Profile 执行。

### 4.3 发布快照与一致性

发布时先解析一次运行上下文，包含：

- `schemaVersion`、Profile ID / revision、配置内容哈希和精确 Flink 版本。
- Runner URI、SHA-256、RayFlow 构建版本。
- 基础镜像 digest；作业镜像构建完成后单独保存其 digest。
- 主 JAR、附加依赖及运行时依赖清单，包括 URI、checksum、加载位置。
- 运行时 ID、部署模式、Operator 枚举和必要的非敏感运行配置。

同一份上下文同时用于保存快照和提交构建。不得先从当前运行时构建、再重新读取配置保存快照。

构建重试必须使用旧快照；构建完成回调只更新镜像结果，不丢弃运行资产快照。执行时校验目标运行时与快照一致；不一致时要求重新发布。执行记录记录最终实际选择的 Profile 和资产指纹。

修订文件及产物需保留到所有引用它们的发布版本退出保留期；删除或禁用新建能力不代表可以删除历史执行所需资产。

## 5. 数据库与资源隔离

建议使用以下增量字段；具体 DDL 在实施分支按项目 [迁移规范](database-migrations.md) 编写，不修改已发布 migration。

| 表 | 拟新增字段 | 用途 |
| --- | --- | --- |
| `rf_flink_cluster` | `runtime_profile_id`、`runtime_profile_revision` | 显式绑定运行时 |
| `rf_job_version` | `runtime_profile_snapshot_json` | 独立于现有 `JobResponse` 保存不可变运行资产快照 |
| `rf_flink_jar_resource` | `runtime_profile_id`、`runtime_profile_revision`，允许空值 | 区分 Profile 托管资产与用户通用资产 |

执行快照先复用 `JobRuntimeSnapshotBuilder` 的提交参数 JSON，补 Profile、Flink 版本和资产指纹；有查询需求时再增加索引字段。

当前系统资源 SQL 使用 `(resource_name, resource_version)` 唯一键。两个版本可能使用同名、同版本 Paimon 资源但对应不同 adapter，因此必须同步调整：

1. Profile 托管系统资源按 `(profile_id, revision, resource_name, resource_version)` 去重。
2. 不属于 Profile 的用户/通用资源保留原有作用域规则，通过分开的部分唯一索引处理空 Profile，避免 NULL 导致约束失效。
3. Bootstrap、初始化 SQL、后端资源查重、内置资源识别、下拉列表和按名称查询均加入 Profile 条件。
4. 托管资源只能被同 Profile 修订引用；通用资源按明确兼容声明检查，不能默认为“验证过所有 2.x”。
5. 校验主 JAR 与附加依赖；Paimon Action 的依赖要求从 Profile 读取，移除全局默认版本的硬绑定。
6. 初始化新 Profile 仅注册资源，不批量修改已有作业。当前 `init-system-flink-jar-resources.sql` 中修复 Paimon 作业的逻辑必须拆为独立迁移动作，禁止下载/注册 2.3 资源时改写 2.2 作业。

对象存储采用不可变路径：

```text
flink-jars/profiles/flink-2.2/r1/<filename>
flink-jars/profiles/flink-2.3/r1/<filename>
flink-runners/<rayflow-build>/flink-2.2.1/<sha256>.jar
flink-runners/<rayflow-build>/flink-2.3.0/<sha256>.jar
```

历史对象和资源 ID 保持有效，不通过重命名文件或更新已有记录实现跨版本切换。

## 6. Makefile 现有命令审计

入口是仓库根目录 [Makefile](../Makefile)，相关脚本位于 [scripts](../scripts)。以下是当前行为，区别于下一节拟实现的命令。

| 现有命令 | 实际行为 | 需要解决的问题 |
| --- | --- | --- |
| `make setup-flink-paimon` | 下载依赖、检查 JAR，再调用运行时目录检查 | 默认可交互；下载脚本默认清理旧包，并可能改写 `backend/.env` |
| `make prepare-flink-runtime` | 先下载/补齐依赖，设置 `CLEAN_STALE=1`，再检查目录 | 不是只读检查；没有统一显式传递整个版本选择上下文 |
| `make verify-flink-libs` | 调用下载脚本，缺包会下载；关闭 env 写入与旧包清理 | 名字是 verify，实际包含写文件及网络操作 |
| `make verify-flink-paimon-matrix` | 在临时目录强制下载当前清单的全部 JAR | 验证的是下载链路与文件结构，不是所有版本组合，也没有执行 Flink 作业 |
| `make mirror-flink-base-image` | 读取 `.env` 和默认清单，同步指定基础镜像 | 没有 Profile 隔离；需明确源镜像、目标镜像与参数优先级 |
| `make init-system-artifacts` / `make init` | 下载依赖，重新创建 backend 触发 Bootstrap，然后执行系统资源 SQL | 会修改系统资源和部分 Paimon 作业，不能当成普通下载命令 |
| `make run-backend` | 先构建一份默认 SQL Runner | 本地启动没有双 Runner 产物 |
| `make dev-up` / `prod-up` 等 | 多个启动、重建、重启目标依赖 `prepare-flink-runtime` | 必须只准备该部署绑定的 Profile，不能顺带切全局版本 |
| `make check-scripts` | 维护脚本检查入口 | 增加 Profile 参数、清理边界及下载失败测试 |

### 6.1 当前脚本的具体限制

- `setup_flink_paimon_libs.sh` 从单一 manifest 取默认值。仅设置 `RAYFLOW_FLINK_VERSION=2.3.0` 时，CDC 默认仍可能是 `3.6.0-2.2`，触发后缀校验失败。
- Kafka 默认存在按版本线拼接 `5.0.0-<line>` 的行为，拼出的坐标不代表 Maven 仓库存在该产物。
- `CLEAN_STALE=1` 会按文件名模式删除同一托管目录里的其他版本，混放两个版本会互相清理。
- `WRITE_ENV=1` 会写全局 Flink、连接器、内置镜像等配置；下载 2.3 可能改变下一次启动使用的版本。
- `prepare_flink_runtime.sh` 主要统计文件名模式和数量，不验证完整精确版本矩阵、内容 checksum 或实际类加载兼容性。
- 下载检查目前优先使用 `jar tf` 或 `unzip`；工具缺失时退化为非空检查。不能将“检查通过”表述为完整运行兼容。
- Makefile 和脚本对命令行参数、环境变量、`.env` 的处理不一致，必须统一解析而不是逐个命令补默认值。

## 7. Makefile 双版本命令设计

### 7.1 公共参数

保留已有命令名称，统一增加以下参数：

| 参数 | 设计含义 |
| --- | --- |
| `PROFILE` | 必填或使用默认 `flink-2.2`；批量命令支持 `all` |
| `PROFILE_REVISION` | 未指定时读取索引中的当前修订，随后打印并锁定精确修订 |
| `CAPABILITIES` | 默认检查整个 Profile 声明的目标能力；可显式指定 `core` 等子集 |
| `OFFLINE=1` | 禁止网络，只使用本地锁定产物；缺失立即失败 |
| `FORCE=1` | 重新下载并核验所选 Profile 产物，不改变版本清单 |
| `CLEAN_STALE=1` | 仅清理选中修订的未引用托管临时/多余文件，不处理其他修订及 `custom/` |
| `REPORT_DIR` | 输出每个 Profile 的机器可读结果和摘要 |

Profile 选择优先级统一为 Make 命令行参数 > 显式环境参数 > 默认 Profile 索引；脚本载入 `.env` 不得覆盖显式参数。

已锁定 Profile 的版本字段不能用 `RAYFLOW_FLINK_VERSION` 等参数局部覆盖。不一致时失败并提示创建新修订。为兼容旧入口，仅传精确 `RAYFLOW_FLINK_VERSION=2.2.1/2.3.0` 且未传 Profile 时可以映射到对应 Profile；禁止静默拼装混合矩阵。

已有 `RAYFLOW_FLINK_LIB_DIR` 作为高级目录覆盖时，目录必须有 Profile 归属标记且与选中修订一致。旧无标记目录先走显式迁移，不能直接接管和清理。

### 7.2 命令职责（实施后）

| 命令 | 预期职责 | 副作用 |
| --- | --- | --- |
| `make list-flink-profiles`（新增） | 列出 Profile、修订、精确版本、能力验证状态 | 只读 |
| `make check-flink-profile`（新增） | 校验配置、引用、版本和校验和字段完整性 | 只读，可离线 |
| `make setup-flink-paimon PROFILE=...` | 根据锁定清单下载所选依赖并核验，保留原入口 | 仅写所选 Profile 资产目录，不写 `.env` |
| `make verify-flink-libs PROFILE=...` | 检查本地精确文件、checksum、JAR 结构和重复依赖 | 严格只读；缺包报错，不下载 |
| `make prepare-flink-runtime PROFILE=...` | 显式组合下载与验证，输出该 Profile 的挂载/同步说明 | 可写资产目录，不激活运行时、不重启 |
| `make verify-flink-paimon-matrix PROFILE=...` | 临时目录验证选中清单全部目标产物下载、checksum 和结构 | 只写临时目录/报告，不改部署目录 |
| `make build-flink-runners PROFILE=...`（新增） | 分版本构建 Runner，生成构建元数据和 checksum | 写隔离构建目录 |
| `make verify-flink-runtime PROFILE=... RUNTIME_ID=...`（新增） | 对指定测试运行时执行提交、SQL、连接器与状态恢复测试 | 创建测试作业和测试数据，仅在显式指定测试环境执行 |
| `make mirror-flink-base-image PROFILE=... TARGET_IMAGE=...` | 同步该 Profile 对应基础镜像并记录 digest | 拉取/推送镜像，不改变默认 Profile |
| `make init-system-artifacts PROFILE=...` | 幂等注册所选修订的系统资源 | 写对象存储/数据库；不自动修复业务作业或重建 backend |

`init-system-artifacts` 的无重启目标需要独立初始化入口配合，不能只删除当前重建 backend 的步骤。保留 `make init` 作为默认 Profile 的别名，帮助信息明确其持久化副作用。

`PROFILE=all` 对下载、检查、Runner 构建和系统资源注册逐 Profile 执行，分别报告结果，任一失败整体非零退出；不得让一个未完成 Profile 被另一个成功结果掩盖。镜像同步仍要求单 Profile 和明确目标镜像。

`verify-flink-runtime` 不进入普通 `make check-all`，避免静态检查触发远端作业。运行时级测试必须有专用 namespace、对象存储前缀/测试表和清理规则。

### 7.3 预期使用流程

以下命令是待实现接口示例，当前 Makefile 尚不支持这些新增参数和目标。

```bash
# 查看精确版本与能力状态
make list-flink-profiles
make check-flink-profile PROFILE=all

# 分别下载；运行第二条不覆盖第一条
make setup-flink-paimon PROFILE=flink-2.2
make setup-flink-paimon PROFILE=flink-2.3

# 两条版本线本地只读检查
make verify-flink-libs PROFILE=all OFFLINE=1

# 在临时目录复核完整下载链路
make verify-flink-paimon-matrix PROFILE=all

# 构建两份 Runner
make build-flink-runners PROFILE=all

# 准备所选运行时依赖并输出部署说明
make prepare-flink-runtime PROFILE=flink-2.3

# 注册两套已准备好的系统资源
make init-system-artifacts PROFILE=all
```

如果 2.3 某项连接器还未确定，完整矩阵检查必须失败并列出缺失能力；可显式使用 `CAPABILITIES=core` 验证基础能力，但报告必须标明“仅 core 通过”，不得宣称完整 Profile 就绪。

无需默认支持下载时切换 Compose 内置版本。使用部署配置中的 `RAYFLOW_BUILTIN_FLINK_PROFILE` 显式选定内置 Profile，由启动命令解析其镜像和目录；下载命令不修改此值。

### 7.4 下载与目录隔离

```text
deploy/docker/flink/profiles/
  flink-2.2/r1/
    profile.lock.properties
    rayflow/                 # 清单托管依赖
    custom/                  # 该 Profile 的人工依赖
  flink-2.3/r1/
    profile.lock.properties
    rayflow/
    custom/
backend/runtime-artifacts/<rayflow-build>/
  flink-2.2/r1/runner.jar
  flink-2.3/r1/runner.jar
```

下载过程：校验清单 → 获取目录锁 → 下载到该修订的 staging 目录 → 校验 checksum 和 JAR 结构 → 写清单指纹 → 原子发布。任意下载失败保留原可用目录，不先删除现有依赖。首次产物审核生成校验和；日常下载只验证，不自动用下载结果更新可信校验和。

同一 Profile 的并发命令使用文件锁或原子锁目录；不同 Profile 可独立执行。清理前校验目录归属、规范化路径和边界，禁止清理 Profile 根目录、其他修订、用户自定义目录或经符号链接跳转的外部位置。

历史 `deploy/docker/flink/custom-lib` 已在 S3 运行时安装链路验证后移除。迁移期间不得让本地目录和 S3 安装目录同时进入同一个 Flink classpath。

## 8. 构建与部署改造

### 8.1 双 Runner 构建

- 通过 `-Dflink.version=2.2.1` / `2.3.0` 分别构建 Runner 模块，并使用分离输出目录；不改变后端默认编译版本。
- 为两次构建写入 `flinkVersion`、Profile 修订、RayFlow 构建版本和代码版本元数据，产物分别归档。
- 不能并行写同一个 Maven `target`，不能第二次构建覆盖第一次的产物。
- `Makefile run-backend`、`backend/Dockerfile.dev`、`backend/Dockerfile.prod`、CI 均需要接入双产物准备。
- 后端镜像包含两份 Runner 或读取两份明确挂载的产物；不能继续通过通配符复制为一个全局 `rayflow-flink-sql-runner.jar`。

RayFlow 后端的 `paimon-flink-2.2` 属于控制面依赖，需要审计其实际使用的 Paimon API 和传递 Flink 依赖。不要为了双版本在同一后端 classpath 同时加入两套 Flink/Paimon adapter。若控制面 API 无需 adapter，考虑收敛到稳定 Paimon 模块；必须依赖版本专属 API 时再隔离适配层。这与远端运行时使用哪套 JAR 分别验证。

### 8.2 Session 与 Application 部署

- Compose 的内置集群仍默认是 2.2.1，RayFlow 可以同时接入外部 2.3.0。
- 本地双集群验收增加独立 Compose override/服务组：不同服务名、REST/Gateway 端口、卷和依赖挂载；这是同机验收设施，不要求每个部署都启动两套集群。
- `docker-compose.dev.yml`、`deploy/docker-compose.yml` 的挂载参数与 `make prepare-flink-runtime` 使用同一解析结果，避免脚本检查新目录而容器仍挂旧目录。
- Helm 值增加 Profile 和修订；默认镜像、依赖卷、Gateway 镜像均由同一 Profile 确定。
- K8s Session 每个运行时使用独立配置和依赖视图；Application 每个发布版本镜像只包含所属 Profile 的 Runner/依赖。
- 外部 Standalone 的 JM、TM 和 Gateway 同步同一份清单；下载和 prepare 命令只输出同步说明，不自动连接外部机器。
- Flink S3 文件系统插件使用目标 Flink 发行包配套版本；Paimon S3 依赖与 Flink S3 插件分开登记，不互相替代。

## 9. 兼容性证据与待核实项

现有 2.2 清单记录：Flink `2.2.1`、Paimon `1.4.2`、CDC `3.6.0-2.2`、Kafka `5.0.0-2.2`。这是仓库基线，不等于本次已完成集成验证。

截至本次资料核对：

- [Flink 2.3.0 官方发布说明](https://flink.apache.org/2026/06/25/apache-flink-2.3.0-release-announcement/)确认该版本已发布。
- [Operator 1.16.0 发布说明](https://flink.apache.org/2026/09/15/apache-flink-kubernetes-operator-1.16.0-release-announcement/)明确包含 Flink 2.2.x / 2.3.x。部署升级需同步 CRD，验证 `v2_3`，并检查配置和资源字段变化。
- [Flink 2.3 Kafka 文档](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/table/kafka/)在本次检查时仍提示没有对应 Connector；该 stable 链接内容可能随版本更新，实施时必须再次核实实际发行产物。
- 2.3 的 Paimon、各类 CDC、Kafka 精确坐标、Java 运行要求、状态兼容性尚未全部核验，不在文档中猜测版本。

### 9.1 Paimon 2.0 补充调研（2026-09-16）

不能只依据项目当前的 Paimon 1.4.2 判断整个 Paimon 项目的 Flink 支持范围。本次同时核查了新版正式发行、官方矩阵和 Maven Central：

| 证据 | 结果 | 含义 |
| --- | --- | --- |
| [Paimon 2.0.0 正式发布](https://github.com/apache/paimon/releases/tag/release-2.0.0) | 2.0.0 已发布 | 应纳入候选调研，不能把 1.4.2 当作唯一可选版本 |
| [Paimon 2.0 Flink 官方矩阵](https://paimon.apache.org/docs/2.0/flink/quick-start/) | 列出 Flink 2.2、2.1、2.0 及部分 1.x，未列 2.3 | 有 Paimon 2.0 不等于支持 Flink 2.3 |
| [Paimon 2.0 下载清单](https://paimon.apache.org/docs/2.0/project/download/) | 提供 `paimon-flink-2.2-2.0.0.jar`、Action 与 S3 2.0.0 | Flink 2.2.x 可增加 Paimon 2.0.0 升级候选；现有 1.4.2 保持不动 |
| Maven Central `org/apache/paimon/paimon-flink-2.2/maven-metadata.xml` | 包含 `2.0.0`；对应 POM 返回 HTTP 200 | 确认实际发布坐标存在 |
| Maven Central `org/apache/paimon/paimon-flink-2.3/maven-metadata.xml` 及其 `2.0.0` POM | 本次请求均返回 HTTP 404 | 未找到该坐标的正式产物；不能拼接下载地址后宣称可用 |
| [master 安装文档](https://paimon.apache.org/docs/master/flink/installation/) | 展示开发快照；不作为生产正式版本依据 | 开发分支版本号不能代替正式兼容声明 |

进一步核验 Maven Central 元数据：`paimon-flink-cdc`、`paimon-flink-action`、`paimon-s3` 均包含 `2.0.0`；Kafka SQL Connector 已列出 `5.0.0-2.2`，四类 CDC SQL Connector 已列出 `3.6.0-2.2`，本次均未找到 `-2.3` 发行版本。MySQL JDBC `8.0.27` POM 可获取，Shaded Hadoop 元数据包含 `2.8.3-10.0`。后两项仅登记为现有基线的复用候选，不因为“产物存在”宣称已在 Flink 2.3 验证。

页面不再使用笼统“待确定/待适配”占位：已有产物显示精确候选版本及兼容依据的缺口；没有目标版本产物显示“暂无对应配套版本”并列出已检查的正式版本；平台自产 Runner 标明编译目标和“平台尚未构建”。两条版本线组件行和顺序一致。

结论：Paimon 2.0.0 是 Flink 2.2.x 的候选升级路径；Flink 2.3.x 的正式 Paimon 配套版本仍未确认。这里的“未确认”不是断言技术上绝对不能运行，也不排除将来发布适配包；需独立验证后才可启用。网页展示当前配置、已调研候选与实际验收结果三个层次，不自动升级 Paimon，也不变更现有湖表。

依赖接纳条件：官方兼容声明/发布说明 → 实际 Maven 产物可获取 → 内容校验 → 编译/加载验证 → 真实读写与恢复验证。若采用自编译 Connector，必须明确来源提交、补丁、维护责任和独立产物版本，不能冒充官方已支持版本。

## 10. 历史数据迁移与回滚

1. 先增加允许空值的字段和新索引逻辑，保持旧记录可读。
2. 生成只读迁移报告，列出运行时探测版本、资源归属、历史发布快照和待人工确认项。
3. 只将能够确认的 2.2.1 运行时/资源映射到 `flink-2.2`；其他 `2.x` 和版本未知的运行时不猜测归属。
4. 历史发布版本根据历史镜像、依赖和构建证据补快照。不能用当前运行时版本冒充当时的版本。
5. 无法证明归属的历史发布版本保留查看和审计能力，但重新执行前需要补证或重新发布；已运行作业仍允许监控、取消和采集诊断，不因缺少 Profile 失去管理能力。
6. 双版本资源注册不得覆盖旧 URI、资源 ID、checksum 或已发布修订。
7. 应用回滚保留扩展字段和旧资源；旧后端版本若不理解 2.3 Profile，必须阻止其接管新版本提交，不能静默回退 Runner。

有状态迁移单独执行：从 2.2 作业生成保留快照 → 在隔离的 2.3 测试运行时验证恢复 → 验证状态、输出和 Connector 行为 → 按切换窗口重新发布。保留原 2.2 镜像、依赖和升级前快照。不得假设 2.3 新生成的状态可以降级给 2.2 恢复。

## 11. 具体实施拆分

| 阶段 | 主要文件/模块 | 交付与完成条件 |
| --- | --- | --- |
| A：配置和依赖矩阵 | Profile 清单、Registry、原 manifest 兼容输出 | 两个版本配置可解析；未知 Connector 显式列为未验证 |
| B：命令链路 | `Makefile`、`setup_flink_paimon_libs.sh`、`prepare_flink_runtime.sh`、`verify_flink_paimon_matrix.sh`、`mirror_flink_base_image.sh` | 下载隔离、只读 verify、批量报告、无全局 env 副作用 |
| C：Runner | Runner POM、构建脚本、`SqlRunnerJarResolver`、两个 Dockerfile | 两份独立产物和元数据，错版本/缺文件明确失败 |
| D：运行时与提交 | `FlinkCluster*`、REST/Gateway 提交器、预览服务、K8s manifest/preflight | 两版绑定和所有提交路径选对资产；运行时版本变化能被发现 |
| E：资源与发布 | `JobVersionService`、`JobRuntimeSnapshotBuilder`、`FlinkJobImagePublisher`、依赖校验、Bootstrap、初始化 SQL、Flyway | 系统资源不互相覆盖，发布/构建重试/执行使用同一快照 |
| F：前端与部署 | 运行时表单、JAR 资源列表、SDK、Compose、Helm、env 初始化脚本 | Profile 可见；部署与下载选择一致；历史兼容提示明确 |
| G：验收与迁移 | 两版测试环境、迁移报告、运维文档、原 roadmap | 双版本同时运行并通过能力矩阵，完成迁移及回滚演练 |

每个阶段保留可检查的中间产物，但在 G 完成前不宣称完整双版本支持。2.3 Connector 不可用时明确阻塞对应能力，不能通过放宽校验完成验收。

## 12. 验收标准

### 12.1 命令与文件

- 连续准备 2.2、2.3，再重复准备 2.2，另一个 Profile 所有文件哈希保持不变。
- `verify-flink-libs OFFLINE=1` 不联网、不下载、不改 `.env`；缺文件、坏 checksum、重复 Connector 返回非零。
- 注入 404、超时、损坏 JAR、错误校验和，现有可用依赖不被删除。
- 同 Profile 并发下载不产生半成品，不同 Profile 可独立完成。
- `PROFILE=all` 报告每条版本线结果，任一失败返回失败；基础能力通过不能掩盖完整矩阵失败。
- 下载及初始化 2.3 前后，2.2 的系统资源 URI、兼容范围、作业定义和发布状态不变。
- 旧参数冲突、目录归属不符、未知 Profile、未知修订均明确失败。

### 12.2 提交与资产一致性

- 两版 Runner 均独立编译和验证；Runner 2.2 → Runtime 2.3 等错配在提交前失败。
- 同一后端同时提交两个版本的 SQL/JAR 作业，预览缓存和上传产物不串用。
- 测试三种部署模式，以及每种模式实际支持的提交路径；未适用路径标记 N/A。
- Gateway SQL、Runner SQL、预览 SELECT / INSERT、UDF/作业依赖分别测试。
- K8s 镜像构建、失败重试、完成回调都保留原 Profile 快照；修改默认 Profile 不影响旧版本重试。
- CRD 缺少 `v2_3` 时预检失败；正确 Operator/CRD 下两个版本均可创建并运行。
- 版本切换后旧发布版本不得静默在新运行时启动。

### 12.3 功能与状态

| 能力 | 2.2.1 | 2.3.0 | 通过依据 |
| --- | --- | --- | --- |
| 基础 JAR / SQL / 预览 | 待回归 | 待验证 | 作业完成/持续运行、结果正确、取消成功 |
| Kafka | 待回归 | 依赖待核实 | 读写、checkpoint、失败恢复 |
| Paimon + S3 | 待回归 | 依赖待核实 | Catalog、读写、提交与恢复 |
| MySQL / PostgreSQL / MongoDB / SQL Server CDC | 各自回归 | 各自核实 | 初始同步、增量、位点恢复 |
| 状态监控与诊断 | 待回归 | 待验证 | 状态转换、日志、Checkpoint/Savepoint 查询 |
| 2.2 → 2.3 有状态迁移 | 升级前状态保存 | 目标恢复验证 | 状态完整、输出语义正确、回滚路径可用 |

验收报告必须记录精确 Profile 修订、Runner checksum、镜像 digest、Connector 坐标、测试环境、结果和已知限制；下载成功或 Maven 编译成功不能替代运行验收。
