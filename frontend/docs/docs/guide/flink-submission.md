# Flink 任务提交方式

为了更好地理解与管理实时任务，本篇文档将分为两部分：首先介绍 **Apache Flink 的通用提交模式与相关接口**，然后详细解析 **RayFlow 平台中 Flink 2.X 任务的具体提交机制与实现**。

---

## 第一部分：Flink 核心提交模式与接口介绍

Flink 提供了多样化的机制来适应不同规模和生命周期的实时流计算任务。

### 1. 部署与运行模式 (Deployment Modes)

从资源管理的角度看，Flink 主要有以下三种部署模式：

*   **Application Mode (应用模式 —— 生产推荐)**
    *   **工作原理**：用户的应用程序 `main()` 方法直接运行在集群的 JobManager (JM) 上。客户端只负责将 JAR 包和配置上传至集群，JobGraph 的生成与解析全部在 JM 端本地完成。
    *   **优点**：显著减轻客户端的 CPU 和带宽压力，且每个 Application 独享一个 JobManager，资源隔离性极佳。
    *   **缺点**：每次启动任务都需要为该 Application 申请新的集群资源，冷启动稍慢。
*   **Session Mode (会话模式 —— 适合调试与多任务共享)**
    *   **工作原理**：集群（包含 JM 和 TM 资源）提前预拉起并长期保持运行。客户端将任务物理图（JobGraph）通过网络发送给正在运行的 JobManager。
    *   **优点**：作业启动速度极快，无需经历集群初始化和申请资源的漫长等待，适合开发测试或执行海量短作业。
    *   **缺点**：隔离性差。所有任务共享 JobManager 资源，一旦某一任务发生严重的内存泄露或 JVM Crash，可能会波及 Session 集群内的所有其他任务。
*   **Per-Job Mode (单作业模式 —— Flink 2.0+ 已废弃)**
    *   **工作原理**：客户端在本地执行程序生成 JobGraph，然后为该作业单独申请拉起一套集群。
    *   **现状**：由于在客户端生成逻辑拓扑需要较重的依赖以及巨大的本地资源消耗，**Flink 2.X 已经彻底移除了该模式**，完全由 **Application Mode** 替代。

### 2. 物理提交接口 (Client Interfaces)

从开发和平台集成的角度看，向 Flink 提交作业主要有以下三种物理接口：

*   **REST API (HTTP/JSON 协议 —— 现代平台首选)**
    *   JobManager 暴露了 Web 服务器（默认端口 `8081`）和一套标准 RESTful API。
    *   通常包含上传文件（`POST /jars/upload`）、运行作业（`POST /jars/:jarid/run`）、监控状态（`GET /jobs/:jobid`）、停止作业（`PATCH /jobs/:jobid?mode=cancel`）等接口。
    *   **特点**：极度轻量，无需复杂的 Hadoop/Yarn 依赖或 Kubernetes 客户端，**RayFlow 即采用此方式**。
*   **CLI (命令行工具 —— 适合运维手动操作)**
    *   使用 Flink 安装包内置的 `bin/flink` 脚本在终端中提交（如 `flink run` 或 `flink run-application`）。
    *   **特点**：使用方便，但在代码化集成中较重，不适合作为调度系统与管理平台的核心底层交互手段。
*   **Java Programmatic Client (编程式 SDK —— 适合重量级系统控制)**
    *   利用 Flink 提供的 `ClusterDescriptor` 和 `ClusterClient` 在 Java 代码中直接构建拓扑并向 YARN/Kubernetes 物理端点提交流程。
    *   **特点**：控制极为精细；但需要全套的 Flink Classpath 环境，容易引发极其头疼的 ClassLoader 冲突，并且本地必须具备相应的 Hadoop 凭证或 K8s 证书。

### 3. Flink 2.X 在 SQL 提交上的新生态 (SQL Gateway)

传统 Flink SQL 提交通常需要封装自定义的 SQL 执行 JAR。
RayFlow 当前面向 Flink 2.X 设计，优先使用官方 **SQL Gateway**。它向外暴露了标准的 REST/JDBC 接口，外部系统只需发送 `POST /v1/sessions/:session_handle/statements`，携带纯文本 SQL 语句，网关便能代为解析、优化，并自动在后端的 Flink 运行时上运行，使得 SQL 的提交流程高度规范化。

---

## 第二部分：RayFlow 平台 Flink 2.X 任务提交机制

RayFlow 针对 Apache Flink 2.X（默认基于 Flink 2.3.0 + Java 17 构建 SQL Runner）提供了一种**轻量、无状态**的任务提交与管理方案。平台无需在本地配置繁重的 Hadoop 客户端或 Kubernetes 凭证，完全通过 Flink 的 **REST API** 闭环管理作业生命周期。

### 1. 提交机制概览

RayFlow 后端服务 `rayflow-server` 并不直接拉起 Flink 进程，而是通过封装的 `FlinkRestClient` 直接与远端的 Flink JobManager 通信。

整个提交流程如下：
1. **健康检查**：在提交作业前，平台首先检查 Flink 运行时的 REST 端点是否可用。
2. **JAR 包上传**：将执行文件（JAR 或者是 SQL 引导 JAR）通过 REST 接口上传至 Flink 的临时存储中，获得临时的 `jarId`。
3. **物理运行**：向 Flink 发送 `runJar` 请求，携带配置的运行参数、并行度、保存点（Savepoint）路径以及 Main Class。
4. **状态托管**：启动成功后，Flink 会返回一个全局唯一的 `flinkJobId`，RayFlow 会将其记录在本地数据库中，并将作业状态更新为 `RUNNING`。后续的作业取消（Cancel）、状态监控与触发 Savepoint 均通过该 `flinkJobId` 交互。

### 2. JAR 作业提交

对于用户自主打包的 JAR 任务，RayFlow 提供了原生的物理提交流程：

- **内容指定**：用户需要在作业内容中提供 JAR 作业包在服务器上的物理路径。
- **核心参数**：
  - **主类 (Main Class)**：JAR 包的入口类（例如 `com.example.MyFlinkJob`）。
  - **启动参数 (Arguments)**：传递给 `main` 方法的命令行参数字符串。
  - **并行度 (Parallelism)**：任务的并发执行度。
  - **保存点路径 (Savepoint Path)**：可选项。若指定，Flink 将从该快照路径恢复执行。

平台内部的执行伪代码如下：
```java
String jarId = restClient.uploadJar(new File(job.getContent()));
String flinkJobId = restClient.runJar(
    jarId, 
    job.getMainClass(), 
    job.getArgs(), 
    job.getParallelism(), 
    job.getSavepointPath()
);
```

### 3. SQL 作业提交

Flink SQL 通常没有可以直接运行的 JAR 包。为了支持 SQL 任务，RayFlow 独立设计并集成了 **`RayFlow SQL Runner`** 机制。

*   **核心组件**：`rayflow-flink-sql-runner` 是一个精简的 Flink Java 应用程序，作为 SQL 执行的载体。
*   **物理提交方式**：
    1. **参数编码**：RayFlow 后端将用户编写的 SQL 语句和作业名称通过 Base64 进行 URL 安全编码，避免特殊字符在命令行传递时被截断或转义。
    2. **启动代理 JAR**：RayFlow 将 `RayFlow SQL Runner` 的 JAR 包上传到 Flink JobManager。
    3. **传递参数运行**：通过 REST 启动该 JAR，入口类为 `com.rayflow.flink.sqlrunner.RayFlowSqlRunner`，并附带以下运行参数：
       ```bash
       --sql-base64 <Base64编码后的SQL语句>
       --job-name-base64 <Base64编码后的任务名称>
       --parallelism <并行度>
       ```
*   **SQL Runner 内部执行逻辑**：
    *   **解码参数**：还原 SQL 语句和作业名称。
    *   **环境初始化**：
      ```java
      StreamExecutionEnvironment env = StreamExecutionEnvironment.getExecutionEnvironment();
      EnvironmentSettings settings = EnvironmentSettings.newInstance().inStreamingMode().build();
      StreamTableEnvironment tableEnv = StreamTableEnvironment.create(env, settings);
      ```
    *   **配置与多语句执行**：
        *   支持 `SET` 语句配置 Flink 属性（例如 `SET 'table.exec.state.ttl' = '3600000'`）。
        *   支持 `CREATE TABLE`、`CREATE CATALOG` 等定义语句，通过 `tableEnv.executeSql()` 立即执行。
        *   支持 `INSERT` 写入语句，会通过 `statementSet.addInsertSql()` 统一添加至 StatementSet 中，实现多流拓扑的合并优化。
    *   **提交拓扑**：调用 `statementSet.execute()` 将最终拓扑提交给 JobManager。
    *   **约束**：Flink SQL 任务中必须包含至少一个 `INSERT` 写入语句，否则会抛出异常。

### 4. 支持的运行时模式

当前 RayFlow 围绕 REST API 设计：
- 推荐使用已拉起的 **Flink Session 模式** 集群（无论该 Session 集群是运行在 Yarn、Kubernetes 还是 Standalone 模式下）。
- 只需要在 RayFlow 控制台登记 Flink 运行时的 REST 访问地址（例如 `http://127.0.0.1:8081`）即可快速完成对接。
