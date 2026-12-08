# 资源中心数据源方案

资源中心新增一级栏目 **数据源**，接替现有的 **StarRocks 仓** 入口。MySQL、SQL Server、PostgreSQL、MongoDB、StarRocks 和 Doris 都在同一列表中管理。点开一条 StarRocks 连接后，可以继续使用 Catalog 和库表浏览、SQL 预览、部署管理及现有操作权限。

第一期交付六类连接的配置、检测和元数据浏览。第二期支持作业引用和运行时检测。Paimon 湖、Flink 运行时、Kafka、Fluss、Debezium 和服务器继续在各自栏目管理。

## 1. 页面与操作

| 页面 | 内容 |
| --- | --- |
| 数据源列表 | 名称、类型、地址、默认库、状态、最近检测时间和操作。支持搜索名称或地址，在「类型」表头筛选。 |
| 新建与编辑 | 先选择数据库类型，再填写对应的连接参数。保存前可测试当前配置，保存后可重新检测。连接地址和端口保持原值时，密码留空可沿用原凭据。 |
| 连接详情 | 点击连接名称进入元数据浏览。StarRocks 详情复用现有浏览和部署组件。 |
| 引用作业 | 接入作业引用后，点击引用数查看并跳转到关联作业。已有 StarRocks 作业可沿用现有连接 ID 查询。 |

列表的「检测结果」与「启用状态」各自展示。检测结果可为未检测、检测中、成功或失败，修改地址、认证或 TLS 后将原检测结果标为待验证。加载列表时读取最近结果，检测由用户发起。

### 各类型配置

| 类型 | 连接表单 | 元数据浏览 |
| --- | --- | --- |
| MySQL | 主机、端口、默认数据库、账号、密码、TLS | 数据库、表、视图、字段 |
| SQL Server | 主机、端口、数据库、默认 Schema、账号、密码、TLS | 当前数据库的 Schema、表、视图、字段 |
| PostgreSQL | 主机、端口、数据库、默认 Schema、账号、密码、TLS | 当前数据库的 Schema、表、视图、字段 |
| MongoDB | 主机列表或 SRV 地址、目标库、认证库 `authSource`、账号、密码、TLS | 数据库、集合、索引。字段结构如需展示，标注为样本文档推断结果 |
| StarRocks | 复用现有 FE 地址、查询端口、默认库、账号和密码配置 | 复用现有 Catalog、库表、分区、定义和预览 |
| Doris | FE 地址、查询端口、默认 Catalog、默认库、账号、密码、TLS | Catalog、数据库、表、视图、字段 |

StarRocks 和 Doris 可以共用 MySQL JDBC 的连接工厂。库表枚举和可用操作按数据库类型实现。MongoDB 用独立驱动，通过 `ping` 做连接检测，再独立检查目标库的元数据访问权限。 [StarRocks 连接说明](https://docs.starrocks.io/docs/deployment/manage_deployment/post_deployment_setup/) · [Doris MySQL 协议](https://doris.apache.org/docs/4.x/connection-integration/mysql-proto/) · [MongoDB Java 驱动](https://www.mongodb.com/docs/drivers/java/sync/current/connection/mongoclient/)

## 2. StarRocks 兼容方案

资源中心在数据源列表展示已有的 StarRocks 连接。StarRocks SQL 作业和历史发布快照保存 `starrocksConnectionId`，连接修改和删除继续走现有服务。 [资源中心页面](../frontend/admin/src/features/resource-center/resource-center-page.tsx) · [StarRocks 连接接口](../backend/rayflow-server/src/main/java/com/rayflow/server/controller/StarRocksConnectionController.java) · [StarRocks 部署接口](../backend/rayflow-server/src/main/java/com/rayflow/server/controller/StarRocksDeploymentJobController.java)

| 现有功能 | 切换后的行为 |
| --- | --- |
| 「StarRocks 仓」一级栏目 | 改为「数据源」。点击 StarRocks 行可进入连接详情及仓库操作。数据源列表顶部保留「StarRocks 部署作业」入口，查看跨连接的部署作业。 |
| `/resource-center?tab=starrocks` | 跳到数据源列表，并选中 StarRocks 筛选。旧链接带 `connectionId` 时定位到原连接详情。 |
| StarRocks SQL 作业、调度和发布历史 | 保持原连接 ID 与调用关系。新建 StarRocks SQL 作业仍只选择 StarRocks 连接。 |
| 现有权限 | 数据源列表按当前用户对各类型的访问权限返回记录。StarRocks 的查看、查询、DDL 和部署操作继续由原权限控制。 |

## 3. 后端实现与凭据

- **统一查询，新类型统一存储。** 数据源查询按工作空间聚合新连接与现有 StarRocks 记录。新类型连接保存名称、类型、连接参数、加密凭据、启用状态和最近检测结果。接口用「类型 + 资源 ID」标识，避免两套记录的数字 ID 冲突。首期 Flyway 新增新类型所需结构，现有 StarRocks 外键保持有效。
- **连接工厂按类型组装参数。** 后端已有 PostgreSQL、MySQL 和 SQL Server 驱动。公共逻辑负责超时、释放连接和脱敏错误，各类型负责连接参数和元数据查询。驱动与连接参数由后端支持范围约束，界面只展示对应类型可配置的选项。 [后端驱动依赖](../backend/rayflow-server/pom.xml)
- **凭据复用现有加密能力。** 密码单独填写并加密保存，MongoDB URI 只接收连接地址和支持的拓扑选项。列表和详情返回脱敏信息。服务端按工作空间校验读取、管理和作业使用权限，部署时由运行环境的网络策略约束可访问的数据网段。 [现有凭据加密实现](../backend/rayflow-server/src/main/java/com/rayflow/server/security/SecretCipher.java)
- **连通、认证和库权限分别反馈。** 检测结果注明来源为 RayFlow 后端，区分 DNS、网络、TLS、认证与目标库权限。元数据只返回数据库账号有权看到的对象。生产只读和测试读写分别用独立连接及数据库账号，写入由数据库权限约束。

## 4. 作业引用

第二期将数据源作为作业的结构化配置。作业选择连接和使用位置，保存数据源引用及必要的库、Schema 和表名。提交时校验工作空间、连接状态和权限，在执行环境按 Connector 所需形式注入凭据。导出只保存引用，跨环境导入提供连接映射。

新建「DB SQL」作业时，先选数据库类型，再选择该类型的数据源。支持 MySQL、PostgreSQL、SQL Server、StarRocks 与 Doris，请使用所选数据库的 SQL 方言。MySQL、PostgreSQL、SQL Server 与 Doris 支持单条只读查询，建议绑定只有查询权限的数据库账号。StarRocks 查询和写入沿用原有规则。`1.6.4` 将作业、模板和调度节点的正式类型统一为 `DB_SQL`。历史版本、旧导入文件及 API 的旧筛选值仍可读取，原连接和结果断言继续生效。导入时自动匹配同类型、同名的数据库连接。连接名称有变化时，可在预检中选择同类型的目标连接。

MySQL、PostgreSQL、SQL Server 与 Doris 的数据源被作业或已发布版本引用时，删除请求会被拒绝。停用数据源后，作业仍可导出并在目标环境重新绑定连接。

检测页面增加「从所选 Flink 运行时检测」。平台检测和运行时检测独立记录，分别展示。先接 Flink SQL 的 JDBC 场景，再根据实际 Connector 接入 MongoDB、CDC 与其他写入方式。连接被作业引用时，停用或删除前展示受影响作业，数据库账号轮换后可手动重新检测。

## 5. 交付与验收

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| 第一期 · 统一入口 | 新列表、六类连接表单、测试连接、库表和集合浏览、StarRocks 详情兼容 | 六类都能新增、编辑和测试。每类覆盖成功、认证失败及网络超时。支持 TLS 的类型另测证书校验失败。旧 StarRocks 深链能打开原连接，已有作业和部署记录继续可用。 |
| 第二期 · 作业使用 | 引用数及弹窗、受影响作业、导入映射、运行时检测 | 相同数据源可被多个作业引用，引用数准确。跨环境导入能重新绑定。平台与 Flink Pod 连通结果不同时，界面能区分。生产只读账号执行写入被拒绝。 |

首期验收同时覆盖工作空间隔离和凭据脱敏。使用无权账号访问其他工作空间的数据源或 StarRocks 专属操作时，应由服务端拒绝。
