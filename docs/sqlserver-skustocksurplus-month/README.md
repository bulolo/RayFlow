# WMS 月末库存结存迁移到 RayFlow

`SKUSTOCKSURPLUS_MONTH` 采用 **DB SQL 作业 + 任务调度**。RayFlow 后端通过 JDBC 连接现有 Windows SQL Server，由 SQL Server 执行已部署的 `usp_SyncSkuStockMonthly`。

## 当前落地状态

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| 月末 Cron 快捷项 | 已完成，`1.6.5` 分支 | 工作流调度设置中选择「每月末 23:59」，填入 `0 59 23 L * ?`，表示每月最后一天 23:59:00。前端可预览并保存，日期字段支持 `L`。 |
| SQL Server 数据源 | 已支持 | 可在资源中心创建 SQL Server 数据源并测试连接。生产网络和执行权限仍需在部署环境核验。 |
| 数据源 SQL 操作权限 | 已实现，代码检查通过 | 权限策略在数据源配置；默认只允许 QUERY，可按需开放 COMMAND；SQL Server 可开放无参数 PROCEDURE。实际 SQL Server 权限拒绝仍需测试库验收。 |
| SQL Server 过程部署 | 已实现，测试库验收待做 | 可保存当前定义、部署到多个 SQL Server 数据源、按目标卸载，并记录部署状态；不保存定义版本或历史。修改定义后，已部署目标标为待更新。 |
| DB SQL 调用存储过程 | 已实现，测试库验收待做 | SQL Server 支持单条无参数 `EXEC` / `EXECUTE`，作业保存和运行时都校验数据源的 PROCEDURE 权限。 |
| 工作流切换 | 未执行 | DolphinScheduler 现有流程继续负责生产调度；待存储过程模式通过测试库验收后再评估切换。 |

原作业触发于月末 `23:59:59`。快捷项默认在 `23:59:00` 触发，若要完全保持原秒级时刻，可在 Cron 输入框填写六段表达式 `59 59 23 L * ?`。原七段表达式 `59 59 23 L * ? *` 也可使用。工作流时区设为 `Asia/Shanghai`；预览按浏览器本地时区显示，实际调度按工作流时区计算。

## 存储过程是什么，代码在哪里

存储过程是一个有名字、保存在 SQL Server 数据库里的 SQL 程序。它不是独立运行的 Windows 程序，也不自动对应磁盘上的 `.sql` 文件。这个场景中，过程名是 `usp_SyncSkuStockMonthly`，数据库是 `SCPRD_REPL`，实际 Schema 需要先查询确认。

此前核对的 DolphinScheduler 工作流里有 SQL 节点，内容以 `CREATE OR ALTER PROCEDURE ... BEGIN ... END` 开头。这一段是**定义或更新过程的代码**。DolphinScheduler 会保存该节点的 SQL 文本；节点执行后，SQL Server 才会把过程定义保存为数据库对象。另一个写着 `EXEC usp_SyncSkuStockMonthly;` 的节点只是**调用过程**，真正的循环建表和插入逻辑在过程定义里。

查看 SQL Server 当前保存的定义，可以在连接 `SCPRD_REPL` 的 SSMS 或 Azure Data Studio 查询窗口执行下面的只读 SQL。执行账号需要有查看定义的权限。

```sql
SELECT s.name AS schema_name,
       p.name AS procedure_name,
       m.definition
FROM sys.procedures AS p
JOIN sys.schemas AS s ON s.schema_id = p.schema_id
JOIN sys.sql_modules AS m ON m.object_id = p.object_id
WHERE p.name = N'usp_SyncSkuStockMonthly';
```

当前可编辑的代码在 DolphinScheduler 工作流中定义过程的 SQL 节点，也可以在 SSMS 或 Azure Data Studio 查询窗口运行完整的 `CREATE OR ALTER PROCEDURE [schema].[usp_SyncSkuStockMonthly] ...` 脚本。只改 DolphinScheduler 节点不会立即更新数据库对象，必须执行 DDL 才会生效。

在「资源中心 → 数据源」打开「SQL Server 过程部署」，新建部署并保存过程 SQL。执行部署时可选择一个或多个 SQL Server 数据源，RayFlow 将定义分别部署到各数据源的数据库并记录状态。定义修改后，已部署目标会标为“待更新”；选择目标重新部署后恢复为“已部署”。也可以按目标卸载数据库中的过程；卸载不删除 RayFlow 部署定义，所有目标卸载后才可删除部署。过程名或 Schema 有变更时，需先卸载旧过程。平台不保留过程定义版本或历史记录。日常调度由绑定 SQL Server 数据源的 DB SQL 作业调用过程。

## 线上作业核对

2026-12-08 从数据中心 Kubernetes 集群内只读查询 DolphinScheduler 3.3.2 元数据库，定位到 `Wms / SKUSTOCKSURPLUS_MONTH`，工作流编号 `167252147716384`，版本 `7`。节点引用数据源 `sqlServer 从`（ID `3`），数据库是 `SCPRD_REPL`。DolphinScheduler Worker 到该数据源的 `1433` 端口可达。迁移时还需从实际部署 RayFlow 后端的环境验证网络、TLS 证书和 SQL Server 执行权限。

| 节点 | 当前行为 | 迁移处理 |
| --- | --- | --- |
| 清理数据 | 已禁用。SQL 曾按固定日期清理 `wmwhse1` 和 `wmwhse2` 的 `2026-07-31` 记录。 | 保持禁用，月度流程不包含该节点。 |
| `usp_SyncSkuStockMonthly` | 执行 `CREATE OR ALTER PROCEDURE`，遍历 `wmwhse1` 至 `wmwhse11`。 | 将过程定义作为数据库变更按需发布。首次切换前确认线上定义和 Schema。 |
| 执行脚本 | `EXEC usp_SyncSkuStockMonthly;` | RayFlow DB SQL 作业调用带 Schema 的过程。 |

原 Cron 为 `59 59 23 L * ? *`，时区 `Asia/Shanghai`，每月最后一天 23:59:59 触发。最近三次定时运行的调用耗时约 **25 秒、408 秒、413 秒**。例如 11 月任务的计划时间为 `2026-11-30 23:59:59`，实际调用在 `12-01 00:00:01` 开始。实际运行时间跨月，后续如加入月份入参，应以明确的业务月份处理补跑。

## 目标迁移操作

以下步骤描述平台已实现的操作路径。先在隔离 SQL Server 测试库验收完整闭环，再评估生产切换；本指南不表示已获准切换生产。

### 1. 配置 SQL Server 数据源

由数据库维护者在目标库核对过程实际 Schema 和数据库是否可写。数据源名称中的「从」只用于识别现有连接，切换时以实际数据库和运行账号验证为准。下面是只读核对语句，可分开使用。

```sql
SELECT DB_NAME() AS database_name,
       DATABASEPROPERTYEX(DB_NAME(), 'Updateability') AS updateability;
```

```sql
SELECT SCHEMA_NAME(schema_id) AS procedure_schema, name, modify_date
FROM sys.procedures
WHERE name = N'usp_SyncSkuStockMonthly';
```

确认 `wmwhse1` 至 `wmwhse11` 的源表 `RTX_SKUSTOCKSURPLUS` 和目标表 `SKUSTOCKSURPLUS_MONTH`。建议由数据库维护者预建缺失目标表，并用专用账号调用过程。若过程内继续建表或执行动态 SQL，需要验证执行上下文实际能读取源表、插入目标表以及按需建表。普通所有权链不会自动覆盖动态 SQL 的权限校验，数据库侧可评估模块签名或受限的 `EXECUTE AS`。 [SQL Server EXECUTE AS](https://learn.microsoft.com/en-us/sql/t-sql/statements/execute-as-clause-transact-sql) · [EXECUTE 与动态 SQL 权限](https://learn.microsoft.com/en-us/sql/t-sql/language-elements/execute-transact-sql)

在「资源中心 → 数据源」新建 SQL Server 连接，例如 `WMS 月末库存同步`，填写 Windows SQL Server 地址、端口、库名和专用账号，完成连接测试。先用测试库，正式切换时再绑定生产连接。日常执行账号授予指定过程的 `EXECUTE` 权限，过程内部对象访问由数据库维护者核对。

### 2. 创建并部署 SQL Server 过程（功能已实现，待测试库验收）

打开「资源中心 → 数据源 → SQL Server 过程部署」，新建部署，录入 DolphinScheduler 中 `CREATE OR ALTER PROCEDURE` 节点里的完整定义。保存后选择一个或多个目标 SQL Server 数据源并部署；每个数据源独立显示部署状态和错误。目标需允许 COMMAND 操作。验收时还需确认：修改定义会标记目标待更新；卸载只删除所选数据库的过程，不删除 RayFlow 部署定义；全部卸载后才能删除部署。首次部署先使用测试库，并核对数据库中的过程定义。

### 3. 新建并发布 DB SQL 存储过程作业（功能已实现，待测试库验收）

先在 SQL Server 数据源配置中允许 `PROCEDURE` 操作（新数据源默认只允许 `QUERY`）。然后在「开发视图 → 作业」新建 **DB SQL** 作业 `wms-sku-stock-monthly`，绑定已部署过程的数据源，SQL 类型选 **调用存储过程**，SQL 编辑器填写下面这一行并发布。示例中的 `dbo` 要换成实际 Schema。当前实现限定为单条无参数调用；手动运行和工作流调度执行时都会检查数据源权限。

```sql
EXEC [dbo].[usp_SyncSkuStockMonthly];
```

过程定义由数据库维护者通过单独的 DDL 批次发布，可沿用现有定义。运行日志记录过程调用和耗时，业务完整性通过逐仓查询核对。现有 `SET NOCOUNT ON` 下，实际插入行数需要由存储过程或验收查询另行提供。 [CREATE PROCEDURE 批次规则](https://learn.microsoft.com/en-us/sql/t-sql/statements/create-procedure-transact-sql)

### 4. 配置任务调度和切换

1. 新建工作流 `SKUSTOCKSURPLUS_MONTH`，添加一个引用已发布作业的 **DB SQL** 节点。节点超时先设 **25 分钟**，自动重试设 **0**，工作流选择**禁止并发**并配置失败告警。新流程先保持暂停，在测试库手动运行。
2. 月末 Cron 的预览和保存已落地。快捷项「每月末 23:59」生成 `0 59 23 L * ?`。如需维持原 `23:59:59` 触发时间，填 `59 59 23 L * ?`，并设置时区 `Asia/Shanghai`。 [后端 Cron 服务](../../backend/rayflow-server/src/main/java/com/rayflow/server/service/SchedulerCronService.java) · [前端调度设置](../../frontend/admin/src/features/scheduler/components/scheduler-config-modals.tsx)
3. 切换时，确认旧流程没有在跑，再暂停 DolphinScheduler 的调度并启用 RayFlow。两边避免同时触发。需要回切时先停止 RayFlow 继续调度，核对当月已提交结果，再决定是否需要补跑。

## 月末数据和补跑验收

现有过程挑选 `ADDDATE` 在月末当天、且严格大于目标表 `MAX(ADDDATE)` 的记录。按这套规则迁移，能保留当前行为，也会保留其边界。切换前在测试库验证以下场景。

- **部分成功**。11 个 Schema 依次运行，原过程没有显式事务包住整次调用。中途失败后，前面的 Schema 可能已经写入。超时或连接断开时先逐仓核对，再补跑。
- **迟到与时间戳并列**。如果前一次只写入了一部分，同一 `ADDDATE` 的后到记录或较早到达的历史月末记录可能被全表最大时间戳跳过。若目标为空，现有逻辑还会扫描源表中全部符合条件的历史月末记录。
- **按仓核对**。逐仓确认指定月份的源记录数、目标记录数和源有目标无的 `SERIALKEY`，同时核对首次运行、同月份重跑、某仓缺表和 SQL 报错。下面以 `wmwhse1` 的 2026 年 11 月为例，可通过 SQL Server DB SQL 作业执行，实际验收覆盖 11 个 Schema。

```sql
SELECT COUNT_BIG(*) AS missing_rows
FROM wmwhse1.RTX_SKUSTOCKSURPLUS AS src
WHERE src.ADDDATE >= '20261130' AND src.ADDDATE < '20261201'
  AND NOT EXISTS (
    SELECT 1
    FROM wmwhse1.SKUSTOCKSURPLUS_MONTH AS dst
    WHERE dst.SERIALKEY = src.SERIALKEY
      AND dst.ADDDATE >= '20261130' AND dst.ADDDATE < '20261201'
  );
```

如果需要可靠补跑历史月份，另行改造过程，显式接收业务月份，用月末当天的半开时间范围筛选，按目标现有主键 `SERIALKEY` 补缺。切换前确认同一仓内 `SERIALKEY` 跨月份保持唯一，以及业务需要的是补缺还是更新已有记录。调度禁止并发只约束当前工作流。如果过程仍可被其他客户端调用，应在 SQL Server 侧对同一同步过程串行化，例如用 `sp_getapplock`，并明确每仓提交还是全批回滚。 [SQL Server 应用锁](https://learn.microsoft.com/en-us/sql/relational-databases/system-stored-procedures/sp-getapplock-transact-sql)

## 验收状态和剩余事项

1. 月末 Cron 前端预览、快捷选择和保存：`scheduler-config-modals.test.tsx` 的 14 项测试通过；后端 `SchedulerCronServiceTest` 通过。
2. SQL Server 过程部署、卸载和 DB SQL 调用：已实现，代码已编译。卸载按目标执行 `DROP PROCEDURE IF EXISTS`；部署/卸载要求数据源允许 `COMMAND`，DB SQL 调用要求允许 `PROCEDURE`。
3. 隔离 SQL Server 测试库验收仍待完成：创建/更新过程、逐目标部署状态、编辑后待更新、卸载、名称或 Schema 变更保护、手动和工作流调用、权限拒绝、SQL 错误、超时与取消后的提交状态。
4. 生产切换前需从实际部署 RayFlow 后端的网络验证 SQL Server 可达性、TLS 证书和专用账号权限，并核对部署与调用身份。本次没有对生产 SQL Server 执行写操作。

### 兼容性验收

- 月末 Cron 快捷选择及日期字段 `L` 的预览、保存已通过前端测试；后端继续使用现有 Cron 计算逻辑。已覆盖大小月、平闰年二月、当前分钟内即将触发的月底边界，以及常见原有 Cron 表达式回归。
- DB SQL 作业的 `QUERY / COMMAND / PROCEDURE` 类型权限统一由数据源配置控制，默认只允许 `QUERY`。SQL Server 支持 `PROCEDURE`；其他关系型数据库和 StarRocks 只提供适用的查询、数据变更选项；MongoDB 不提供 DB SQL 操作。StarRocks 保留现有角色权限作为额外校验。迁移会为已有 StarRocks 连接保留此前的查询和命令能力，新建连接默认只读。
- 月末 Cron 与存储过程调用是独立能力。现有普通工作流调度可以使用月末 Cron；存储过程作业代码已实现；手动运行和工作流调用仍需在隔离测试库分别验收。

本次调研读取了调度配置和历史记录，并测试 DolphinScheduler Worker 到 SQL Server 的 TCP 连通性。本地 `1.6.5` 开发库已清理旧定义版本列和版本历史表，并更新 Flyway 校验值；SQL Server 测试库写入和生产切换仍需实施验收。
