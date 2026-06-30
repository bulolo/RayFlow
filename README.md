<div align="center">

# 🐟 RayFlow

**Flink / Fluss / Paimon 实时流湖仓任务发布编排平台**

RayFlow 是一个面向流处理与流式数据湖的统一开发与任务管理平台，提供 Apache Flink 作业全生命周期编排、Apache Fluss 极速实时流通道以及 Apache Paimon 冰川数据湖的集中式管理入口，全面释放流湖仓一体化数据潜能。

[![Spring Boot](https://img.shields.io/badge/Spring_Boot-3.3+-6DB33F?logo=spring-boot)](https://spring.io/)
[![Next.js](https://img.shields.io/badge/Next.js-16+-000000?logo=next.js)](https://nextjs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16+-336791?logo=postgresql)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7+-DC382D?logo=redis)](https://redis.io/)

[English](./README_EN.md) | 简体中文

[开源仓库](https://github.com/bulolo/RayFlow) | [官网首页](http://localhost:8004) | [文档站](http://localhost:8003) | [管理后台](http://localhost:8080)

<p>
  <a href="https://github.com/bulolo/RayFlow">
    <img src="https://img.shields.io/badge/⭐_Star-项目-yellow?style=for-the-badge&logo=github" alt="Star"/>
  </a>
</p>

**如果这个项目对你有帮助，请点击右上角 ⭐ Star 支持一下，这是对开发者最大的鼓励！**

</div>

---

## 💡 使用场景

| 场景 | 描述 |
|------|------|
| ⚡ **Flink 流计算任务托管** | 支持 Flink SQL 和 JAR 作业的向导提交与全生命周期状态追踪，提供 Savepoint 快照管理与一键状态回滚。 |
| 🌊 **极速流数据接入 (Fluss)** | 内置 Apache Fluss 极速流数据存储通道，实现秒级海量事件捕获、Topic 元数据检索与状态治理。 |
| ❄️ **冰川数据湖仓编排 (Paimon)** | 支持 Apache Paimon 数据湖 Catalog 统一挂载，提供流湖数据离线沉降与批流一体探索的统一数据入口。 |
| 🛡️ **数据源与配置收口** | 统一管理 Postgres, Redis 及流集群物理凭证，配合精细的 Project 逻辑隔离，防范集群直连越权风险。 |

---

## 🎯 项目亮点

- ✅ **开箱即用**: `make dev-up` 一键在本地拉起全栈开发环境（包含 Admin 前端、Website 官网、Nginx 反代理、Spring Boot 后端、Postgres 数据库和 Redis 缓存共 6 大核心容器）。
- ✅ **物理级隔离与脱水**: 支持 `make sync-ce` 与 `make publish-ce-github` 开源同步引擎，在 `ee`（企业版）分支下开发，一键完成私有脚本脱水过滤并发布至 GitHub。
- ✅ **企业友好型 UI**: 前端管理后台完全重塑为 Next.js 16 App Router + TailwindCSS 架构，配备精致的 Sonner 弹窗提示与全局异常隔离边界（Error Boundary）。
- ✅ **统一的 API SDK 通信**: 前端通过 Orval 与自定义 Fetch 拦截器实现强类型 API 通讯，网络故障自动被动报错，开发规范坚固。

---

## ✨ 核心特性

### 🎯 控制面后台 (Control Plane Admin)
- **📝 作业可视化编排**: 支持 Flink SQL 与 JAR 任务在线编辑与提交，直观追踪状态与并行度。
- **👥 物理 Savepoint 追踪**: 快照状态一键创建、物理路径记录、安全归档与流计算灾备状态重置。
- **🌐 流湖元数据速览**: Fluss Topic 的元数据结构与 Paimon Catalog 节点树结构的可视化挂载与查看。

### 🌐 官网推广页 (Website Portal)
- **💫 科技感暗色视觉**: 尊贵的 Cyber-Dark 暗色系渐变网格背景配合 Outfit & Plus Jakarta Sans 现代排版。
- **📊 独立产品定位**: 剔除冗余 SaaS 概念，主推“开源社区版”与“企业私有部署版”的双栏高对比对比，挂载 React 状态响应的演示预约表单。

---

## 🏗️ 技术架构

### 后端技术栈 (Backend)
- **核心框架**: Java 17 + Spring Boot 3.3
- **数据映射**: MyBatis-Plus
- **缓存与数据库**: PostgreSQL 16 + Redis 7
- **打包编译**: Maven 3.9

### 前端技术栈 (Frontend)
- **框架**: Next.js 16 (App Router 模式)
- **语言**: React 19 + TypeScript 5
- **状态管理**: Zustand (声明式状态机)
- **数据交互**: React Query 5 + Axios + Orval SDK 自动生成
- **视觉层**: Tailwind CSS 3 / Vanilla CSS + Sonner Toaster (精致弹窗)
- **包管理**: pnpm 10

---

## 📁 项目结构

```
RayFlow/
├── backend/                        # 🛡️ Java 后端 Maven 多模块工作区
│   ├── rayflow-server/             # 主服务进程 (Spring Boot Controller & Service)
│   ├── rayflow-common/             # 工具类与公共模型定义
│   └── rayflow-flink-core/         # Flink REST API 通信与核心客户端集成
│
├── frontend/
│   ├── admin/                      # 🎯 后台管理控制台 (Next.js 16, 端口: 8001)
│   ├── docs/                       # 📚 文档站点 (VitePress, 端口: 8003)
│   └── website/                    # 🌐 官方展示推广网站 (Next.js 16, 端口: 8004)
│
├── deploy/                         # 🚀 生产环境部署配置 (Dockerfile / Docker Compose / Nginx)
├── scripts/                        # 🛠️ 系统维护脚本 (Orval 生成 / sync-ce 同步工具)
├── docker-compose.dev.yml          # 开发环境一键全栈拓扑
└── Makefile                        # 项目管理与启动脚本 (自动化工具箱)
```

---

## ⚡ 快速开始 (3 分钟)

### 前置要求

- **Docker** >= 20.10 & **Docker Compose** V2
- **Make** 工具

### 1. 克隆项目
```bash
git clone https://github.com/bulolo/RayFlow.git
cd RayFlow
```

### 2. 初始化环境配置
```bash
make dev-init
```
*(该命令会自动拷贝 `backend/.env.example` 为 `backend/.env` 开发配置文件)*

### 3. 启动开发环境
```bash
make dev-up
```
服务启动完毕后，可在本地浏览器访问以下入口：
- 🎯 **Admin 控制台**: http://localhost:8080
- 📚 **Docs 文档站**: http://localhost:8003
- 🌐 **Website 官网**: http://localhost:8004
- 🚀 **后端 API (直连)**: http://localhost:3000
- 🐘 **PostgreSQL**: localhost:5433

---

## 🏗️ 项目管理 (Makefile 命令工具箱)

根目录的 `Makefile` 封装了开发与同步的常用命令，以对齐 OwlApi 开发体验：

| 命令 | 执行动作说明 |
|------|------|
| `make dev-init` | **配置初始化**：自动检测并生成 `backend/.env` 连接配置。 |
| `make dev-up` | **启动开发全栈**：启动后端、Admin、Docs、Nginx、Postgres、Redis，前台输出聚合日志。 |
| `make dev-down` | **停止服务**：停止开发容器，保留数据卷，下次启动数据不丢失。 |
| `make dev-clean` | **重置开发环境**：停止容器并彻底清空数据卷（⚠️ Postgres 库数据将丢失）。 |
| `make prod-up-build` | **生产环境本地构建启动**：按 `deploy/docker-compose.yml` 构建并后台启动生产集群。 |
| `make prod-static-up-build` | **静态站点本地构建启动**：按 OwlApi 模式构建并启动 Docs 文档站与 Website 官网。 |
| `make build-docs` | **构建文档站**：本地构建 VitePress 静态文档。 |
| `make run-docs` | **运行文档站**：本地启动 VitePress 开发服务，默认 `http://localhost:8003`。 |
| `make sync-ce` | **开源脱水过滤**：*(仅限 ee 分支)* 自动物理清除私有脚本与 Makefile EE 标记，生成开源 `ce` 分支推至 Codeup。 |
| `make publish-ce-github` | **同步推送**：拉取最新 Codeup 的 `ce` 代码，比对 Commit 差异并推送到 GitHub 开源官方库。 |

---

## 📄 许可证 (License)

本项目开源版采用 [Apache 2.0 许可证](LICENSE)。

---

<div align="center">

## 📮 联系与反馈

**💬 问题反馈**: [GitHub Issues](https://github.com/bulolo/RayFlow/issues) &nbsp; | &nbsp; **📧 商务咨询**: support@bulolo.cn (Bulolo 团队)

<br>

**⭐ 如果这个项目对您有帮助，请给我们一个 Star！**

Made with ❤️ by RayFlow Dev Team
</div>
