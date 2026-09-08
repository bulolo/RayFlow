<div align="center">

# RayFlow

**下一代湖流平台 · Streaming Lakehouse 控制层**

实时流入湖，毫秒可查，全链路可治。

RayFlow 是以 **Apache Flink + Apache Paimon + Apache Fluss + Flink Kubernetes Operator** 为核心的湖流（Streaming Lakehouse）控制层，让数据在流入湖的瞬间即可被查询、被编排、被治理。平台提供 Flink SQL/JAR 开发运维、湖仓深度浏览、资源中心、工作流编排和执行审计的一体化能力，支持 Standalone Session 与 K8s Operator Application 两类运行闭环，内置 Docker-in-Docker Worker 完成 K8s 镜像构建全流程。

[![Flink](https://img.shields.io/badge/Flink-2.2.1-E6522E?logo=apache-flink)](https://flink.apache.org/)
[![Paimon](https://img.shields.io/badge/Paimon-1.4.2-0B7285)](https://paimon.apache.org/)
[![Fluss](https://img.shields.io/badge/Fluss-Incubating-FF6B35)](https://fluss.apache.org/)
[![Spring Boot](https://img.shields.io/badge/Spring_Boot-3.3.6-6DB33F?logo=spring-boot)](https://spring.io/)
[![Java](https://img.shields.io/badge/Java-17-007396?logo=openjdk)](https://openjdk.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16.1.6-000000?logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.2-61DAFB?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql)](https://www.postgresql.org/)

[English](./README_EN.md) | 简体中文

[官网](https://rayflow.bulolo.cn) | [控制台](http://localhost:8080) | [文档中心](http://localhost:8003)

<p>
  <a href="https://github.com/bulolo/RayFlow">
    <img src="https://img.shields.io/badge/Star-项目-yellow?style=for-the-badge&logo=github" alt="Star">
  </a>
</p>

**如果 RayFlow 对你有帮助，请点击右上角 Star 支持一下。**

</div>

---

## 品牌故事

### 定义：什么是湖流平台

> **湖流（Lake-Stream）**：以 Streaming Lakehouse 为核心范式，将实时流处理的速度与数据湖的规模深度融合，使数据在流入湖的瞬间即可被查询、被治理、被编排的新一代数据基础设施形态。

RayFlow 是为这个范式而生的控制层。

### 起源：一条光线穿透湖面

**Ray** 是一束穿透的光——有方向，有速度，可追踪。  
**Flow** 是湖面下的水流——有深度，有规模，有持续性。

当光线（实时流）穿透湖面（Lakehouse），发生的不是冲突，而是折射与融合：流在湖里留下轨迹，湖因流而获得了实时的生命力。

这就是 RayFlow 的核心意象——

**光速的流，湖量的存，一体的治。**

---

## 项目亮点

- **一体化闭环**：开发作业、运行运维、资源管理、任务调度和执行日志在同一控制台完成。
- **Flink/Paimon 开箱即用**：`make setup-flink-paimon` 交互式准备 Flink、Paimon、CDC、Kafka、JDBC 和 filesystem 依赖。
- **湖仓资源浏览**：Paimon 支持元数据、表定义、快照、manifest、index、文件内容浏览；StarRocks 支持库表、分区、预览和常用操作。
- **SDK 优先对接**：后端 OpenAPI 驱动前端 TypeScript SDK，减少手写接口路径和类型漂移。
- **升级可控**：Flyway 管理数据库结构，Flink/Paimon 版本矩阵可校验，custom-lib 区分 RayFlow 托管依赖和用户自定义依赖。
- **本地开发友好**：一套 Makefile 收口 dev/prod、检查、格式化、SDK、迁移、开发数据和运行依赖。

---

## 最近更新

### v1.0.0 - 企业级 Flink 流批一体开发运维平台

- **开发运维闭环**：完成 SQL/JAR 作业开发、变量管理、SQL 校验、格式化、预览、提交、运行状态追踪和 Flink UI 跳转。
- **资源中心升级**：统一管理 Flink 运行时、Paimon Catalog、StarRocks 数据源、JAR 资源和对象存储依赖。
- **湖仓浏览能力**：Paimon 支持 database/table/schema/表定义/快照/manifest/index/文件内容浏览；StarRocks 支持库表、预览、分区和常用操作。
- **企业版任务调度闭环**：通过 `advanced_scheduler` 授权基于 DAG 编排 Flink 作业，并提供执行记录与日志审计。
- **企业版平台管理**：通过 `multi_tenant_admin` 授权超级管理员跨租户管理；基础的租户内用户隔离仍用于工作空间数据边界。
- **Flink/Paimon 运行环境工具化**：新增 `make setup-flink-paimon`、`make verify-flink-libs`、`make verify-flink-paimon-matrix`，支持交互式准备 Flink/Paimon/CDC/Kafka 依赖。
- **工程规范收口**：统一 API 响应、分页结构、OpenAPI SDK 生成、Flyway 数据库迁移、Makefile 检查命令和前后端代码组织。
- **开发体验优化**：Admin 支持 URL 直达开发/运维视图和指定作业，统一弹窗、提示、字体、编辑器样式和资源浏览窗口体验。

---

## 项目定位

RayFlow 不是单纯的 Flink SQL 编辑器，而是围绕“作业从开发到运维再到编排”的完整平台：

- **开发运维一体**：开发视图管理 SQL/JAR 作业，运维视图跟踪运行状态、Flink Job ID、启动、停止、删除和状态刷新。
- **资源中心**：统一维护 Flink 运行时、Paimon Catalog、StarRocks 数据源、JAR 资源等连接资产。
- **配置中心**：统一管理租户用户、变量、通知渠道、模型提供商和系统配置。
- **任务调度**：用 DAG 工作流编排开发运维里的 Flink 作业，支持串行依赖、运行记录和执行日志。
- **湖仓浏览**：Paimon 支持 catalog/database/table/schema/快照/manifest/index 文件浏览；StarRocks 支持库表浏览、预览、分区和常用操作。
- **生产级工程规范**：Flyway 管理数据库迁移，OpenAPI 生成前端 SDK，Makefile 收口本地开发、检查、迁移和运行依赖。

当前 Runtime 路线也有明确边界：

- **Flink 2.x only**：当前默认围绕 Flink `2.2.1` 构建，不做 Flink `1.x` 兼容。
- **远端 Runtime 模型**：提交目标是已有 Flink Runtime 或 Flink Kubernetes Operator，不采用 `FLINK_HOME` 管理多套本地发行包。
- **K8s 路线清晰**：K8s Application 通过 Flink Kubernetes Operator 完成镜像发布、独立执行 CR、状态同步、Savepoint、诊断、取消与资源回收。

---

## 核心技术栈

RayFlow 当前围绕 **Apache Flink + Apache Paimon + StarRocks + Apache Fluss + Kubernetes** 构建数据开发与运维控制面。下面展示的是各项目官方 Logo 资源，便于快速识别平台技术底座。

<table>
  <tr>
    <td align="center" width="20%" valign="top">
      <a href="https://flink.apache.org/" target="_blank">
        <img src="./frontend/docs/docs/public/tech-logos/flink.png" alt="Apache Flink" height="72">
      </a>
      <br><b>Apache Flink</b>
      <br><sub>默认 2.2.1</sub>
      <br><sub>SQL/JAR 流批一体计算、作业提交、状态同步与 Flink UI 跳转。</sub>
    </td>
    <td align="center" width="20%" valign="top">
      <a href="https://paimon.apache.org/" target="_blank">
        <img src="./frontend/docs/docs/public/tech-logos/paimon-icon.svg" alt="Apache Paimon" height="72">
      </a>
      <br><b>Apache Paimon</b>
      <br><sub>默认 1.4.2</sub>
      <br><sub>湖仓表存储、Catalog、库表、Schema、快照、manifest、index 与文件浏览。</sub>
    </td>
    <td align="center" width="20%" valign="top">
      <a href="https://www.starrocks.io/" target="_blank">
        <img src="./frontend/docs/docs/public/tech-logos/starrocks-icon.svg" alt="StarRocks" height="72">
      </a>
      <br><b>StarRocks</b>
      <br><sub>实时分析库</sub>
      <br><sub>库表浏览、Schema、分区、数据预览、SQL 命令与物化视图操作。</sub>
    </td>
    <td align="center" width="20%" valign="top">
      <a href="https://fluss.apache.org/" target="_blank">
        <img src="./frontend/docs/docs/public/tech-logos/fluss-icon.svg" alt="Apache Fluss" height="72">
      </a>
      <br><b>Apache Fluss</b>
      <br><sub>Incubating</sub>
      <br><sub>湖流一体实时数据管道方向，当前提供集群登记与 Topic 管理入口。</sub>
    </td>
    <td align="center" width="20%" valign="top">
      <a href="https://kubernetes.io/" target="_blank">
        <img src="./frontend/docs/docs/public/tech-logos/kubernetes.svg" alt="Kubernetes" height="72">
      </a>
      <br><b>Kubernetes</b>
      <br><sub>容器云原生编排</sub>
      <br><sub>支持 K8s Application 编排、Pod 状态轮询、诊断事件与物理日志追踪。</sub>
    </td>
  </tr>
</table>

> Logo 来源：Apache Flink 官方 Material 页面、Apache Paimon 官网、StarRocks 官网、Apache Fluss 官方 Logo 页面、Kubernetes 官方 Logo。

---

## 界面预览

<table>
  <tr>
    <td width="50%">
      <img src="./frontend/docs/docs/public/screenshots/8.png" alt="控制台总览">
      <p align="center"><b>控制台总览</b><br>汇总作业状态、资源健康、调度执行与近期操作入口。</p>
    </td>
    <td width="50%">
      <img src="./frontend/docs/docs/public/screenshots/3.png" alt="资源中心">
      <p align="center"><b>资源中心</b><br>集中管理 Flink、Paimon、StarRocks、JAR 等连接资产。</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./frontend/docs/docs/public/screenshots/1.png" alt="流计算开发编辑器">
      <p align="center"><b>开发作业编辑器</b><br>Flink SQL/JAR 作业研发、变量、校验、格式化与提交。</p>
    </td>
    <td width="50%">
      <img src="./frontend/docs/docs/public/screenshots/2.png" alt="开发运维列表">
      <p align="center"><b>开发运维视图</b><br>作业状态、Flink Job ID、运行操作和运维筛选。</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./frontend/docs/docs/public/screenshots/5.png" alt="任务调度">
      <p align="center"><b>任务调度</b><br>基于 DAG 编排开发运维内的 Flink 作业，查看版本、运行状态与执行日志。</p>
    </td>
    <td width="50%">
      <img src="./frontend/docs/docs/public/screenshots/4.png" alt="Paimon 浏览">
      <p align="center"><b>Paimon 湖仓浏览</b><br>Catalog、Database、Table、表定义、快照、manifest 与数据文件浏览。</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./frontend/docs/docs/public/screenshots/6.png" alt="StarRocks 资源浏览">
      <p align="center"><b>StarRocks 管理</b><br>库表浏览、SQL 命令、数据预览、分区与物化视图常用操作。</p>
    </td>
    <td width="50%">
      <img src="./frontend/docs/docs/public/screenshots/7.png" alt="配置中心">
      <p align="center"><b>配置中心</b><br>租户内用户、权限、模型服务、通知渠道与默认参数统一维护。</p>
    </td>
  </tr>
</table>

---

## 当前默认栈

| 层级 | 技术 |
| --- | --- |
| 后端 | Java 17, Spring Boot 3.3.6, MyBatis-Plus, Flyway, Maven |
| 前端 Admin | Next.js 16.1.6, React 19.2, TypeScript 5.9, React Query, Orval SDK, Tailwind CSS, CodeMirror |
| 文档站 | VitePress 2.0 alpha |
| 官网 | Next.js 16.1.6 |
| 数据服务 | PostgreSQL 16, Redis 7, RustFS |
| 计算与湖仓 | Flink 2.2.1, Paimon 1.4.2, Flink CDC 3.6.0-2.2, Kafka SQL Connector 5.0.0-2.2 |
| 开发入口 | Nginx `http://localhost:8080` |

---

## 功能概览

### 开发运维

- SQL/JAR 作业统一管理，支持分组、变量、SQL 校验、格式化、预览、提交与状态追踪。
- 开发视图和运维视图支持 URL 直达：`/development?view=develop`、`/development?view=ops`。
- 开发作业支持直达：`/development?view=develop&jobId=123`。
- SQL 编辑器针对 Flink SQL 变量 `${var}`、Paimon DDL、复杂 ROW/ARRAY 类型做了格式化与诊断优化。
- 运维列表支持状态轮询、Flink UI 跳转和批/流任务区分。

### 资源中心

- 运行时：`内置` 默认指向 Docker Compose 中的 Flink REST 和 SQL Gateway。
- Kubernetes Application：支持 Operator Runtime 配置与权限预检、发布镜像、独立 `FlinkDeployment`、状态同步、Savepoint、诊断、取消与资源回收。
- Paimon Catalog：支持元数据缓存、手动刷新、schema、表定义、快照、manifest、index 和文件内容浏览。
- StarRocks：支持连接测试、库表浏览、表数据预览、SQL 命令、分区查看和物化视图常用操作。
- 服务器连接：支持密码或 SSH 私钥认证，供 Shell 作业直接运行、调试及任务调度复用。
- JAR 资源：支持上传到对象存储，作为 JAR 作业主包或 SQL 作业依赖。

### 任务调度

- 工作流可混合编排“开发运维”中的 Flink 作业和服务器上的远程 Shell 脚本。
- 节点按依赖异步串行推进：上游 Flink 作业或 Shell 脚本结束后才继续下游。
- 失败节点会记录运行状态、退出码和执行日志，便于追踪 Flink 提交或远程脚本问题。
- 开发环境会初始化学习示例：Paimon 快速上手、覆盖写入、维护型 `CALL`、Flink WordCount JAR 作业，以及 `learning-paimon-ods-dwd-dws`、`learning-remote-shell` 调度工作流。`learning-remote-shell` 自动绑定开发 worker 并可直接运行。

### 多租户与权限

- 平台超级管理员可以跨租户管理。
- 租户内用户管理不展示超级管理员。
- 创建组织时需要指定初始租户管理员。
- 默认开发账号由 `backend/.env` 管理。

---

## 快速开始

### 1. 环境要求

- Docker Desktop / Docker Engine
- Docker Compose v2
- Make
- Java 17
- Maven 3.9+
- Node.js 22+
- pnpm 10+

> 后端本地编译建议使用 Java 17。若本机默认 Java 太新，可通过 `BACKEND_JAVA_HOME` 或 macOS `/usr/libexec/java_home -v 17` 指定。

### 2. 初始化配置

```bash
make dev-init
```

该命令会从 [backend/.env.example](./backend/.env.example) 生成 `backend/.env`，并填充开发环境默认值。已有 `backend/.env` 时不会覆盖。

### 3. 运行依赖（可选）

`make dev-up` 会按 runtime manifest 自动补齐 Flink/Paimon 依赖。需要预下载或验证其他版本时可显式执行：

```bash
make setup-flink-paimon
```

交互式终端会提示版本，直接回车使用默认值：

```text
Flink 版本或版本线 [2.2.1]:
Paimon 版本 [1.4.2]:
Flink CDC Maven 版本 [3.6.0-2.2]:
Flink Kafka Connector 版本 [5.0.0-2.2]:
MySQL 驱动版本 [8.0.27]:
Flink Shaded Hadoop 版本 [2.8.3-10.0]:
是否清理旧版本托管依赖？1=是，0=否 [1]:
是否强制重新下载？1=是，0=否 [0]:
```

非交互执行已验证的默认矩阵：

```bash
make setup-flink-paimon RAYFLOW_FLINK_VERSION=2.2.1 RAYFLOW_PAIMON_VERSION=1.4.2 RAYFLOW_FLINK_CDC_VERSION=3.6.0-2.2
```

脚本会自动推导 Paimon Flink 适配线（`2.2.1 -> paimon-flink-2.2`），并校验 CDC、Kafka Connector 的版本后缀必须与 Flink 版本线一致。输入 `2.2` 这类版本线时仍会从 Maven 元数据解析最新 patch。

如果 K8s Application 发布镜像时需要使用内网 Harbor 基础镜像，先把 Flink 基础镜像同步到 `RAYFLOW_BUILTIN_FLINK_IMAGE`。脚本默认拉取并推送 `linux/amd64`，避免在 Apple Silicon 本机误推 `arm64` 镜像导致 K8s Pod `exec format error`：

```bash
REGISTRY_USERNAME=share REGISTRY_PASSWORD=Share2026 make mirror-flink-base-image
```

也可以显式指定源和目标：

```bash
SOURCE_IMAGE=flink:2.2.1 \
TARGET_IMAGE=registry.example.com/rayflow/flink:2.2.1 \
REGISTRY_USERNAME=share \
REGISTRY_PASSWORD=Share2026 \
make mirror-flink-base-image
```

依赖目录：

```text
deploy/docker/flink/custom-lib/
  rayflow/      RayFlow 托管系统 JAR 源文件，由 make setup-flink-paimon 管理
  custom/       管理员自定义全局 JAR，setup 不清理
```

### 4. 启动开发环境

```bash
make dev-up
```

默认入口：

| 服务 | 地址 |
| --- | --- |
| Admin 控制台 | http://localhost:8080 |
| Backend API | http://localhost:3000 |
| API Health | http://localhost:3000/api/health |
| Flink Web UI | http://localhost:8081 |
| Flink SQL Gateway | http://localhost:8083 |
| RustFS S3 API | `http://<本机内网IP>:9000`（以 `make dev-init` 输出为准） |
| RustFS Console | http://localhost:9001 |
| Docs 文档站 | http://localhost:8003 |
| PostgreSQL | 0.0.0.0:5433 |
| Redis | localhost:6379 |

开发默认账号：

| 角色 | 账号 | 密码 |
| --- | --- | --- |
| 超级管理员 | `superadmin@rayflow.cn` | `superadmin123` |
| 默认租户管理员 | `admin@rayflow.cn` | `admin123` |

Website 官网默认不随 `make dev-up` 启动，如需启动：

```bash
docker compose --env-file backend/.env -f docker-compose.dev.yml --profile website up website
```

### 5. 初始化本地开发数据

1.2.9 的平台「作业模板」支持 SQL 与 Shell 类型。升级时历史模板保留为 SQL，并增加五个只读 Shell 巡检示例。创建作业时按类型选择模板，只填充代码，不绑定服务器或改变运行时。Shell 模板需根据描述确认目标服务器的 Bash、Linux 工具或 Docker CLI 及权限；系统不会自动执行模板。

开发后端容器启动时会清理四个后端模块的 `target` 内容并重新编译，保留卷挂载点，避免类重命名或迁移资源删除后仍加载旧产物；此步骤不清理数据库、Redis、对象存储或源码。更新了 `backend/Dockerfile.dev` 后需重新构建开发后端镜像才能使用该启动步骤。生产镜像构建通过 `.dockerignore` 排除本地 `target`，同样不会复用这些产物。

账号与默认工作空间采用仅创建缺失记录的初始化规则：已有账号（包含逻辑删除记录）的密码、邮箱、昵称、角色和状态不会在重启或升级时被覆盖；已有默认工作空间（包含逻辑删除记录）的配置与成员关系也不会被修改。新建默认工作空间时仅绑定配置指定的默认管理员，不自动加入其他用户。初始化密码仅用于创建账号，修改环境变量不会重置已有密码。`make setup-dev` 是显式重置开发测试数据的命令，会覆盖其管理的测试空间和资源配置，不应当作日常启动步骤执行。

```bash
make setup-default
make setup-dev
```

首次启动时，后端 Bootstrap 会自动准备系统 Artifact、内置运行时、Paimon Catalog、站内通知和学习示例。`make setup-default` 可按需为默认工作空间增加 K8s 运行时和镜像仓库；`make setup-dev` 用于一键复刻本地测试环境：创建 `dev` 工作空间，配置测试 Paimon Catalog、StarRocks、Debezium/Kafka Connect、Kafka，以及 `standalone`、`k8s`、`k8s-cdc` Flink 运行时。两个命令创建的 K8s 运行时都默认读取 `~/.kube/data-center-config`，并将 kubeconfig 加密保存，路径可通过 `DEV_TEST_KUBECONFIG_PATH` 覆盖。`setup-dev` 还会从测试 Kafka Connect 自动恢复 Debezium CDC 作业及当前部署状态，并直接从 StarRocks `default_catalog.scm` 恢复表和物化视图部署作业。测试环境连接参数通过 `backend/.env` 中的 `DEV_TEST_*` 配置维护，仓库不保存实际凭据。该命令还会安装 StreamPark 迁移插件，并从同一文件的 `STREAMPARK_*` 配置写入数据库来源；可使用完整的 `STREAMPARK_HOST`、`STREAMPARK_PORT`、`STREAMPARK_DATABASE`、`STREAMPARK_USERNAME` 和 `STREAMPARK_PASSWORD` 参数临时覆盖。未配置 StreamPark 来源时只跳过该来源，不影响其他测试资源初始化。

### 6. 生产部署

```bash
make prod-init
# 检查 deploy/.env 中的镜像仓库与生产密钥
make prod-up
```

生产工作空间、成员、连接和运行时通过管理界面或 API 管理，不再由仓库 SQL 脚本写入。后续升级先执行 `make set-version v=<版本>`，发布镜像后再执行 `make prod-upgrade`；完整备份和安全说明见 [Docker 生产部署](./frontend/docs/docs/deployment/docker.md)。

`setup-default` 可通过 `SETUP_TARGET` 指定目标；`setup-dev` 固定只写入开发 PostgreSQL：

```bash
make dev-up
make setup-default SETUP_TARGET=dev
make setup-dev
```

---

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `make help` | 查看全部项目命令 |
| `make dev-init` | 初始化开发环境配置 |
| `make setup-flink-paimon` | 交互式准备 Flink/Paimon/CDC/Kafka 运行依赖 |
| `make verify-flink-libs` | 校验 `custom-lib` 下 jar 是否完整可读 |
| `make verify-flink-paimon-matrix` | 在临时目录完整下载并校验当前 Flink/Paimon 目标矩阵 |
| `make dev-up` | 前台启动开发环境 |
| `make dev-rebuild` | 后台重建并启动开发环境 |
| `make dev-down` | 停止开发环境 |
| `make dev-clean` | 清理业务数据卷，保留 Maven 缓存 |
| `make dev-purge` | 清理业务数据卷和 Maven 缓存 |
| `make prod-init` | 从模板生成生产配置，不覆盖已有凭据 |
| `make prod-up` | 拉取锁定版本并启动生产集群 |
| `make prod-upgrade` | 拉取新版本、更新容器并等待健康 |
| `make setup-dev` | 一键初始化本地测试工作空间、外部资源、测试任务和 StreamPark 迁移插件 |
| `make run-backend` | 本机启动后端 |
| `make run-admin` | 本机启动 Admin 前端 |
| `make run-docs` | 本机启动文档站 |
| `make build-backend` | Maven 编译后端 |
| `make build-admin` | 构建 Admin |
| `make gen-swagger` | 从后端拉取 OpenAPI |
| `make gen-sdk` | 基于 OpenAPI 生成前端 SDK |
| `make format` | 前端可修复问题自动修复 |
| `make check-admin` | Admin lint + typecheck |
| `make check-backend` | 后端 compile + migration verify |
| `make check-all` | 全量检查 |
| `make migration-new` | 创建当前版本分支的 `V<版本>__changes.sql` |
| `make migration-verify` | 校验数据库迁移规范 |
| `make set-version v=1.0.0` | 统一修改项目版本号 |

---

## Flink/Paimon 版本矩阵

快速检查 Maven artifact 是否存在：

```bash
make verify-flink-paimon-matrix
```

当前项目锁定并验证的目标矩阵：

| Flink | Paimon | Flink CDC | Kafka SQL Connector |
| --- | --- | --- | --- |
| 2.2.1 | 1.4.2 | 3.6.0-2.2 | 5.0.0-2.2 |

版本统一维护在 `backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties`。执行以下命令会在临时目录下载并校验全部目标 JAR，不污染当前运行目录：

```bash
make verify-flink-paimon-matrix
```

该命令会下载多个大 jar，仅在升级兼容性验证时使用。

---

## 前后端 SDK 规范

Admin 前端通过 OpenAPI 生成 SDK，业务代码应优先使用生成的方法和类型，避免手写接口路径。

常规流程：

```bash
make gen-swagger
make gen-sdk
```

生成入口：

```text
frontend/admin/src/lib/sdk/
```

后端 API 响应结构统一为：

```json
{
  "code": 0,
  "data": {},
  "msg": "success"
}
```

分页响应统一为 `list/pagination` 风格：

```json
{
  "code": 0,
  "data": {
    "list": [],
    "pagination": {
      "is_pager": 1,
      "page": 1,
      "size": 10,
      "total": 0,
      "pages": 0
    }
  },
  "msg": "success"
}
```

---

## 数据库迁移规范

RayFlow 使用 Flyway 管理结构变更：

- migration 文件位于 `backend/rayflow-server/src/main/resources/db/migration`。
- 当前初始结构文件为 `V1.0.0__init_schema.sql`。
- `scripts/setup-dev.sql` 只维护开发测试数据，不承载结构变更。
- 新增结构变更使用 `make migration-new` 创建当前版本的 `__changes.sql` 模板。

常用命令：

```bash
make migration-new
make migration-verify
```

详细说明见 [docs/database-migrations.md](./docs/database-migrations.md)。

---

## 项目结构

```text
RayFlow/
  backend/
    rayflow-common/             公共模型、响应结构、工具类
    rayflow-flink-core/         Flink REST/SQL Gateway 对接核心
    rayflow-flink-sql-runner/   SQL Runner 作业模块
    rayflow-server/             Spring Boot 主服务
  frontend/
    admin/                      Next.js 管理控制台
    docs/                       VitePress 文档站
    website/                    官网展示项目
  deploy/
    docker/flink/custom-lib/    Flink 扩展依赖源目录
    nginx/                      Nginx 配置
    docker-compose.yml          生产 Compose
  docs/                         工程文档
  scripts/                      初始化、迁移、SDK、版本和依赖脚本
  docker-compose.dev.yml        开发环境 Compose
  Makefile                      项目命令入口
```

---

## 文档快速导航

- [Pulse 许可证接入](./frontend/docs/docs/deployment/pulse-license.md) - 企业版密钥与安装绑定配置。
- [架构说明](./docs/architecture.md) - 后端、前端、资源中心和部署拓扑说明。
- [REST API 说明](./docs/api.md) - API 设计、响应结构和认证约定。
- [数据库迁移规范](./docs/database-migrations.md) - Flyway migration 命名、边界和校验规则。
- [Flink Runtime Roadmap](./docs/flink-runtime-roadmap.md) - Flink 运行时能力规划。
- [SQL Preview Plan](./docs/sql-preview-plan.md) - SQL 预览执行链路和回调设计。
- [Docs 文档站源码](./frontend/docs/docs) - VitePress 文档内容目录。

---

## 常见问题

### `make setup-flink-paimon` 下载时出现 TLS 或 Maven 连接错误

脚本默认使用多个 Maven 源重试：

```text
https://maven.aliyun.com/repository/public
https://repo.maven.apache.org/maven2
https://repo1.maven.org/maven2
```

如果网络仍不稳定，可以重新执行命令。已下载且校验通过的 jar 会跳过。

### Flink 启动后没有加载 custom-lib 里的 jar

确认 `RAYFLOW_FLINK_LIB_DIR` 指向：

```text
./deploy/docker/flink/custom-lib
```

`custom-lib` 是唯一的宿主机系统 JAR 目录。开发和生产 Compose 直接挂载该目录到 `/opt/rayflow/flink-lib`；Flink 容器启动时在容器内生成 `/opt/flink/lib/rayflow` 运行时视图。运行时视图包含 Paimon、Paimon Action、Paimon CDC、Flink CDC、Kafka、MySQL 驱动、shaded Hadoop 和管理员放入 `custom/` 的公共 JAR。S3 Plugin 统一通过 symlink 从 Flink 自带的 `opt` 目录启用。业务 UDF、业务 SDK 和其他作业专属依赖应在资源中心登记，并在作业的“附加 JAR 依赖”中选择。

外部 Standalone 可执行 `make prepare-flink-runtime` 校验源目录，再按提示把运行时级 JAR 同步到 SQL Gateway（如独立部署）、所有 JobManager 和 TaskManager 的 `<FLINK_HOME>/lib/rayflow`。详细目录和 S3 Plugin 规则见[外部 Standalone JAR 规范](./frontend/docs/docs/guide/flink-standalone-jars.md)。

### Flink UI 跳转打不开

资源中心里的 Flink REST 地址需要对浏览器可访问。开发环境浏览器地址通常是：

```text
http://localhost:8081
```

容器内部地址 `http://flink-jobmanager:8081` 只适合后端服务访问，不适合作为浏览器跳转地址。

### `make check-backend` 使用了错误的 Java 版本

后端需要 Java 17。macOS 可使用：

```bash
make check-backend BACKEND_JAVA_HOME="$(/usr/libexec/java_home -v 17)"
```

### Website 为什么没有随开发环境启动

Website 是独立前台项目，开发环境默认只启动 Admin 和 Docs。需要时用 Compose profile 单独启动，避免主开发链路过重。

---

## 许可证与商业用途

本项目采用 RayFlow 开源许可证，基于 Apache 2.0 思路增加品牌与 SaaS 使用限制：

- 个人和企业内部使用免费。
- 不得移除或修改 UI、控制台、API 响应等位置的 RayFlow 品牌标识。
- 未经书面授权，不得基于本项目提供营利性多租户 SaaS 服务。

完整条款见 [LICENSE](./LICENSE)。

---

<div align="center">

## 联系方式

**问题反馈**: [GitHub Issues](https://github.com/bulolo/RayFlow/issues) &nbsp; | &nbsp; **商务合作**: support@bulolo.cn / bulolo (微信)

<br>

<img src="./frontend/docs/docs/public/images/wechat.jpg" width="160" alt="微信二维码">
<br>
<sub>扫码加入社区 (备注: RayFlow)</sub>

</div>

---

<div align="center">

**如果 RayFlow 对你有帮助，欢迎给项目一个 Star。**

Made with ❤️ by RayFlow Team

</div>

---

## 生态推荐

如果 RayFlow 负责把“数据计算作业”管理起来，也可以看看这些姊妹项目：

- **[CatWiki](https://github.com/bulolo/CatWiki)** - 企业级 AI 知识库平台，面向知识管理、文档解析和 Agentic RAG 问答场景。
- **[OwlApi](https://github.com/bulolo/OwlApi)** - 数据快速变成 API 的开发工具，适合把数据库和数据源转为标准化、可治理的 REST API。
