# 🐟 RayFlow

**Flink / Fluss / Paimon 任务发布管理平台**

RayFlow 是一个面向流处理的任务管理平台，提供 Apache Flink、Fluss 和 Apache Paimon 的统一管理界面，支持作业提交、监控、Savepoint 管理等功能。

---

## 🏗️ 技术栈

| 层级 | 技术 |
|------|------|
| **后端** | Java 17 + Spring Boot 3.3 + MyBatis-Plus |
| **前端 (Admin)** | Vite + React 19 + TypeScript + Ant Design 5 |
| **前端 (Website)** | Next.js 16.1.6 + TypeScript |
| **数据库** | PostgreSQL 16 |
| **缓存** | Redis 7 |
| **构建** | Maven + pnpm |
| **部署** | Docker Compose + Nginx |

## 📁 项目结构

```
RayFlow/
├── backend/              # Java 后端 (Maven 多模块)
│   ├── rayflow-server/   # 主服务
│   ├── rayflow-common/   # 公共模块
│   └── rayflow-flink-core/ # Flink 核心集成
├── frontend/
│   ├── admin/            # 管理后台 (Vite + React)
│   └── website/          # 官网 (Next.js)
├── deploy/               # 部署配置
└── scripts/              # 脚本工具
```

## 🚀 快速开始

### 前置要求

- Java 17+
- Node.js 20+ & pnpm
- Docker & Docker Compose

### 开发环境

```bash
# 一键启动
make dev-up

# 停止
make dev-down
```

### 手动启动

```bash
# 后端
cd backend && mvn -pl rayflow-server -am spring-boot:run

# 前端 Admin
cd frontend/admin && pnpm dev -- --port 8001

# 前端 Website
cd frontend/website && pnpm dev
```

开发环境端口与 OwlApi 保持一致：

- 统一入口: http://localhost:8080
- Backend API 直连: http://localhost:3000
- Admin 容器内端口: 8001
- PostgreSQL: localhost:5433

## 📄 License

[Apache License 2.0](LICENSE)
