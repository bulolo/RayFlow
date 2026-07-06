# Flink 作业提交

RayFlow 当前面向 Flink 2.x 设计，默认内置 Flink 2.2.1 + Java 17。平台不要求在 RayFlow 后端配置 `FLINK_HOME`，作业提交通过已经运行的 Flink Runtime 完成。

## 当前支持范围

- Standalone Session 运行时。
- SQL 作业：REST API + RayFlow SQL Runner，或 SQL Gateway。
- JAR 作业：REST API。
- Cancel、Savepoint、状态同步。
- Flink JAR 资源通过 S3 管理和加载。

K8s Application 已保留数据模型和 UI 字段，但物理提交暂未开放。

## JAR 作业

JAR 作业不再要求用户把文件拷贝到 RayFlow 后端或 Flink 服务器目录。

当前闭环：

1. 在资源中心上传 JAR，文件写入 S3，例如 `s3://rayflow-artifacts/flink-jars/default/my-job/1.0.0/my-job-1.0.0.jar`。
2. 在开发作业右侧配置中选择 `JAR 资源`，或直接填写 `s3://` JAR URI。
3. 启动作业时，RayFlow 后端从 S3 下载临时文件。
4. RayFlow 通过 Flink REST `/jars/upload` 上传到目标 JobManager。
5. RayFlow 调用 `/jars/:jarid/run`，携带 Main Class、启动参数、并行度和 Savepoint 路径。
6. Flink 返回 `flinkJobId` 后，RayFlow 记录运行状态。

## SQL REST 作业

SQL REST 模式通过 `RayFlow SQL Runner` 执行用户 SQL：

1. RayFlow 将 SQL 内容和作业名称进行 Base64 URL 安全编码。
2. 上传 `rayflow-flink-sql-runner` JAR 到 Flink JobManager。
3. 调用 `/jars/:jarid/run`，入口类为 `com.rayflow.flink.sqlrunner.RayFlowSqlRunner`。
4. 如果作业选择了 JAR 依赖，RayFlow 会把资源中心的 S3 URI 作为 Flink REST `classpaths` 传入。

SQL Runner 内部支持：

- `SET` 配置语句。
- `CREATE TABLE`、`CREATE CATALOG` 等定义语句。
- `INSERT` 写入语句。
- 多个 `INSERT` 会合并到 StatementSet 中提交。

SQL REST 作业必须包含至少一个可提交的写入语句。

## SQL Gateway 作业

SQL Gateway 模式适合希望使用 Flink 官方 SQL Gateway 会话能力的场景：

1. RayFlow 打开 SQL Gateway Session。
2. 对作业选择的 JAR 依赖依次执行 `ADD JAR 's3://...'`。
3. 执行前置 `SET`、DDL 等语句。
4. 提交 `INSERT` 或 Statement Set。
5. 从 SQL Gateway 操作结果中读取 Flink Job ID。

## JAR 依赖资源

JAR 资源统一放在资源中心，不做运行时级 lib 挂载：

- SQL REST：通过 `classpaths` 加载。
- SQL Gateway：通过 `ADD JAR` 加载。
- JAR 作业：作为主程序包选择。

这意味着新增 Standalone 或后续 K8s 运行时都可以使用同一套 S3 URI，不需要用户手工登录服务器拷贝 JAR。
