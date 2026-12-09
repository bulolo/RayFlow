# WMS 月末库存结存迁移到 RayFlow

`SKUSTOCKSURPLUS_MONTH` 采用 **DB SQL 作业 + 任务调度**。RayFlow 后端通过 JDBC 连接现有 Windows SQL Server，由 SQL Server 执行已部署的 `usp_SyncSkuStockMonthly`。

当前 RayFlow 的 SQL Server DB SQL 作业只支持单条只读查询。迁移前需要在现有作业类型下增加「调用存储过程」模式。调度界面已经支持预览和保存月末 Cron。

## 线上作业核对

2026-12-08 从数据中心 Kubernetes 集群内只读查询 DolphinScheduler 3.3.2 元数据库，定位到 `Wms / SKUSTOCKSURPLUS_MONTH`，工作流编号 `167252147716384`，版本 `7`。节点引用数据源 `sqlServer 从`（ID `3`），数据库是 `SCPRD_REPL`。DolphinScheduler Worker 到该数据源的 `1433` 端口可达。迁移时还需从实际部署 RayFlow 后端的环境验证网络、TLS 证书和 SQL Server 执行权限。

| 节点 | 当前行为 | 迁移处理 |
| --- | --- | --- |
| 清理数据 | 已禁用。SQL 曾按固定日期清理 `wmwhse1` 和 `wmwhse2` 的 `2026-07-31` 记录。 | 保持禁用，月度流程不包含该节点。 |
| `usp_SyncSkuStockMonthly` | 执行 `CREATE OR ALTER PROCEDURE`，遍历 `wmwhse1` 至 `wmwhse11`。 | 将过程定义作为数据库变更按需发布。首次切换前确认线上定义和 Schema。 |
| 执行脚本 | `EXEC usp_SyncSkuStockMonthly;` | RayFlow DB SQL 作业调用带 Schema 的过程。 |

原 Cron 为 `59 59 23 L * ? *`，时区 `Asia/Shanghai`，每月最后一天 23:59:59 触发。最近三次定时运行的调用耗时约 **25 秒、408 秒、413 秒**。例如 11 月任务的计划时间为 `2026-11-30 23:59:59`，实际调用在 `12-01 00:00:01` 开始。实际运行时间跨月，后续如加入月份入参，应以明确的业务月份处理补跑。

## 上线后的操作方式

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

### 2. 新建并发布 DB SQL 作业

在「开发视图 → 作业」新建 **DB SQL** 作业 `wms-sku-stock-monthly`。数据库类型选 **SQL Server**，绑定上一步的数据源，执行模式选 **调用存储过程**，SQL 编辑器填写下面这一行并发布。示例中的 `dbo` 要换成实际 Schema。

```sql
EXEC [dbo].[usp_SyncSkuStockMonthly];
```

过程定义由数据库维护者通过单独的 DDL 批次发布，可沿用现有定义。运行日志记录过程调用和耗时，业务完整性通过逐仓查询核对。现有 `SET NOCOUNT ON` 下，实际插入行数需要由存储过程或验收查询另行提供。 [CREATE PROCEDURE 批次规则](https://learn.microsoft.com/en-us/sql/t-sql/statements/create-procedure-transact-sql)

### 3. 配置任务调度和切换

1. 新建工作流 `SKUSTOCKSURPLUS_MONTH`，添加一个引用已发布作业的 **DB SQL** 节点。节点超时先设 **25 分钟**，自动重试设 **0**，工作流选择**禁止并发**并配置失败告警。新流程先保持暂停，在测试库手动运行。
2. 保留原调度时刻，使用六段 Cron `59 59 23 L * ?` 和时区 `Asia/Shanghai`。日期字段里的 `L` 代表每月最后一天，可直接在调度设置预览和保存。预览使用浏览器本地时区，实际触发时间以服务端按工作流时区计算的下次运行时间为准。 [后端 Cron 服务](../../backend/rayflow-server/src/main/java/com/rayflow/server/service/SchedulerCronService.java) · [前端调度设置](../../frontend/admin/src/features/scheduler/components/scheduler-config-modals.tsx)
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

## 平台开发和验收范围

1. 扩展现有 **DB SQL** 作业，SQL Server 类型显示「只读查询」和「调用存储过程」。将执行模式、数据源和目标过程保存在发布版本中，手动运行与调度复用同一执行入口。普通查询继续走现有的只读校验。 [DB SQL 执行入口](../../backend/rayflow-server/src/main/java/com/rayflow/server/service/DatabaseSqlExecutionService.java) · [只读 SQL 校验](../../backend/rayflow-server/src/main/java/com/rayflow/server/service/DatabaseReadOnlySqlValidator.java)
2. 首版接受一条带 Schema、无参数的 `EXEC` 或 `EXECUTE`。后端解析过程名，核对该数据源允许调用的过程，并使用 JDBC `CallableStatement` 执行。过程调用与只读查询使用独立的授权，SQL Server 专用账号只授予获准过程的 `EXECUTE` 权限。未来有参数需求时由 JDBC 绑定类型化值。 [JDBC 存储过程调用](https://learn.microsoft.com/en-us/sql/connect/jdbc/using-statements-with-stored-procedures) · [JDBC 输入参数](https://learn.microsoft.com/en-us/sql/connect/jdbc/using-a-stored-procedure-with-input-parameters)
3. 本过程先保持 SQL Server 默认自动提交行为，过程内的事务仍由过程控制。平台消费 JDBC 返回的结果和更新计数后检查过程返回码，SQL 异常或非零返回码判为失败。遇到 `SET NOCOUNT ON` 时，日志将不可获取的行数标为未知。复用现有取消和超时，验证断连及取消后的提交状态，默认关闭自动重试。 [JDBC 返回码](https://learn.microsoft.com/en-us/sql/connect/jdbc/using-a-stored-procedure-with-a-return-status) · [CallableStatement 结果读取顺序](https://learn.microsoft.com/en-us/sql/connect/jdbc/reference/sqlservercallablestatement-class)
4. 在测试库验收手动调用、工作流调用、越权拒绝、SQL 错误告警、超时和月末触发。通过后再按上面的切换流程接管生产。

### 兼容性验收

- Cron 只扩展前端对日期字段 `L` 的识别、预览和保存。后端继续使用现有 Cron 计算逻辑。用现有五段、六段、七段表达式以及常用的每日、每周、固定日期调度做回归，确认保存结果和下次运行时间一致。另测大小月、平闰年二月及 `Asia/Shanghai` 下的月底边界。
- 存储过程模式只在 SQL Server 数据源中显式选择后生效。已有 SQL Server DB SQL 作业继续走只读查询，其他数据库和 StarRocks 已有查询、命令执行逻辑保持原样。发布和导入旧作业时沿用原执行模式。
- 两项能力独立验证。普通调度可以继续引用已有作业，存储过程作业也能用普通 Cron 或手动运行。

本次调研读取了调度配置和历史记录，并测试 DolphinScheduler Worker 到 SQL Server 的 TCP 连通性。RayFlow 后端连通性、测试库写入和生产切换留待实施验收。
