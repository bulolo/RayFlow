# RayFlow — Flink/Fluss/Paimon 任务发布管理平台

## 技术栈选型（最佳实践）

### 后端：Java + Spring Boot 3

对于 Flink/Fluss/Paimon 管理平台，**Java 是无可争议的最佳实践**：

| 理由 | 说明 |
|------|------|
| **原生 JVM 生态** | Flink、Fluss、Paimon 全部基于 JVM，可直接引用 SDK |
| **StreamPark 同款** | 竞品验证过的技术路线 |
| **SDK 级别集成** | 直接调用 Flink Client API 提交作业、管理 Savepoint、构建 JobGraph |
| **Spring Boot 3** | 最新 LTS，支持 GraalVM Native Image，启动速度快 |
| **Spring Security** | 成熟的认证授权方案 |
| **MyBatis-Plus** | 高效 ORM，比 JPA 更灵活 |

### 前端：Vite + React + TypeScript

参考 OwlApi 的 frontend 双模块结构：
- **website** — 官网/文档站（landing page）
- **admin** — 管理后台（核心功能）

### 数据库：PostgreSQL

### 开发环境：Docker Compose（参考 OwlApi 模式）

---

## 项目结构

```
RayFlow/
├── README.md
├── LICENSE (Apache 2.0)
├── Makefile                        # 统一构建命令 (参考 OwlApi)
├── docker-compose.dev.yml          # 本地开发环境
├── .gitignore
│
├── backend/                        # Java + Spring Boot 3
│   ├── pom.xml                     # Maven 构建 (多模块)
│   ├── Dockerfile.dev
│   ├── .env.example
│   │
│   ├── rayflow-server/             # 主服务模块
│   │   ├── pom.xml
│   │   └── src/main/java/com/rayflow/server/
│   │       ├── RayFlowApplication.java
│   │       ├── config/             # 配置类
│   │       │   ├── SecurityConfig.java
│   │       │   ├── WebConfig.java
│   │       │   └── SwaggerConfig.java
│   │       ├── controller/         # REST 控制器
│   │       │   ├── FlinkJobController.java
│   │       │   ├── FlussController.java
│   │       │   ├── PaimonController.java
│   │       │   ├── ProjectController.java
│   │       │   ├── ClusterController.java
│   │       │   └── UserController.java
│   │       ├── service/            # 业务逻辑
│   │       │   ├── flink/
│   │       │   │   ├── FlinkJobService.java
│   │       │   │   ├── FlinkClusterService.java
│   │       │   │   ├── FlinkSavepointService.java
│   │       │   │   └── FlinkRestClient.java
│   │       │   ├── fluss/
│   │       │   │   ├── FlussTopicService.java
│   │       │   │   └── FlussClient.java
│   │       │   ├── paimon/
│   │       │   │   ├── PaimonCatalogService.java
│   │       │   │   └── PaimonClient.java
│   │       │   ├── ProjectService.java
│   │       │   └── UserService.java
│   │       ├── model/              # 实体
│   │       │   ├── entity/
│   │       │   ├── dto/
│   │       │   ├── vo/
│   │       │   └── enums/
│   │       ├── mapper/             # MyBatis-Plus Mapper
│   │       ├── interceptor/        # 拦截器
│   │       └── exception/          # 全局异常处理
│   │
│   ├── rayflow-common/             # 公共模块 (工具类/常量)
│   │   ├── pom.xml
│   │   └── src/main/java/com/rayflow/common/
│   │       ├── result/             # 统一返回结果
│   │       ├── utils/
│   │       └── constants/
│   │
│   └── rayflow-flink-core/         # Flink 核心集成模块
│       ├── pom.xml
│       └── src/main/java/com/rayflow/flink/
│           ├── submit/             # 作业提交
│           ├── client/             # Flink REST/SDK 客户端
│           └── monitor/            # 作业监控
│
├── frontend/                       # 前端 (参考 OwlApi 结构)
│   │
│   ├── website/                    # 🌐 官网 (Next.js)
│   │   ├── package.json
│   │   ├── next.config.ts
│   │   ├── Dockerfile.prod
│   │   ├── tsconfig.json
│   │   ├── public/
│   │   └── src/
│   │       └── app/
│   │           ├── page.tsx        # Landing Page
│   │           ├── layout.tsx
│   │           └── docs/           # 文档页
│   │
│   └── admin/                      # 🖥️ 管理后台 (Vite + React + TS)
│       ├── package.json
│       ├── vite.config.ts
│       ├── tsconfig.json
│       ├── Dockerfile.dev
│       ├── index.html
│       ├── public/
│       │   └── rayflow-logo.svg
│       └── src/
│           ├── main.tsx
│           ├── App.tsx
│           ├── index.css           # 设计系统/全局样式
│           ├── api/                # API 请求层
│           │   ├── client.ts       # Axios 实例
│           │   ├── flink.ts
│           │   ├── fluss.ts
│           │   ├── paimon.ts
│           │   └── project.ts
│           ├── components/         # 通用组件
│           │   ├── Layout/
│           │   │   ├── Sidebar.tsx
│           │   │   ├── Header.tsx
│           │   │   └── AppLayout.tsx
│           │   ├── FlinkJobCard/
│           │   ├── StatusBadge/
│           │   └── ClusterStatus/
│           ├── pages/              # 页面
│           │   ├── Dashboard/
│           │   ├── FlinkJobs/
│           │   ├── FlussManager/
│           │   ├── PaimonCatalog/
│           │   ├── Clusters/
│           │   ├── Projects/
│           │   ├── Settings/
│           │   └── Login/
│           ├── hooks/
│           ├── stores/             # Zustand 状态管理
│           ├── types/
│           └── utils/
│
├── deploy/                         # 部署配置
│   ├── docker-compose.yml          # 生产部署
│   ├── nginx/
│   │   └── default.conf            # Nginx 反代 (参考 OwlApi 模式)
│   ├── Dockerfile.backend
│   └── Dockerfile.frontend
│
├── docs/                           # 项目文档
│   ├── architecture.md
│   └── api.md
│
└── scripts/                        # 脚本工具
    ├── init-db.sql                 # 数据库初始化
    └── setup.sh
```

---

## 后端核心依赖

| 依赖 | 版本 | 用途 |
|------|------|------|
| Spring Boot | 3.3.x | 核心框架 |
| MyBatis-Plus | 3.5.x | ORM |
| PostgreSQL Driver | 42.x | 数据库驱动 |
| Spring Security | 6.x | 认证授权 |
| JWT (jjwt) | 0.12.x | Token |
| Knife4j | 4.x | API 文档 (Swagger 增强) |
| Flink Client | 2.0.x 起 | Flink SDK 集成 |
| Lombok | latest | 简化代码 |
| MapStruct | 1.5.x | DTO 映射 |

## 前端核心依赖 (admin)

| 依赖 | 用途 |
|------|------|
| React 19 | UI 框架 |
| Vite 8.1.x | 构建工具 |
| TypeScript 5.x | 类型安全 |
| React Router v7 | 路由 |
| Ant Design 5 | UI 组件库 |
| Zustand | 状态管理 |
| Axios | HTTP 请求 |
| Recharts | 数据可视化 |
| @ant-design/icons | 图标 |

## 前端核心依赖 (website)

| 依赖 | 用途 |
|------|------|
| Next.js 16.1.6 | SSR 框架（对齐桌面 CatWiki frontend/admin） |
| TypeScript 5.x | 类型安全 |

---

## Docker Compose 开发环境（参考 OwlApi 模式）

```yaml
services:
  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile.dev
    container_name: rayflow_backend_dev
    ports:
      - "3000:3000"
    volumes:
      - ./backend:/app
      - rayflow_m2:/root/.m2
    environment:
      - DB_HOST=postgres
      - DB_PORT=5432
      - DB_NAME=rayflow
      - DB_USER=rayflow
      - DB_PASSWORD=rayflow123
      - REDIS_HOST=redis
      - REDIS_PORT=6379
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy

  admin:
    build:
      context: .
      dockerfile: frontend/admin/Dockerfile.dev
    container_name: rayflow_admin_dev
    command: sh -c "corepack enable && pnpm install && pnpm dev -- --host 0.0.0.0 --port 8001"
    volumes:
      - ./frontend/admin:/workspace/frontend/admin
      - /workspace/node_modules
      - /workspace/frontend/admin/node_modules

  nginx:
    image: nginx:alpine
    container_name: rayflow_nginx_dev
    ports:
      - "8080:80"
    volumes:
      - ./deploy/nginx/default.conf:/etc/nginx/conf.d/default.conf
    depends_on:
      - backend
      - admin

  postgres:
    image: postgres:16-alpine
    container_name: rayflow_postgres_dev
    environment:
      POSTGRES_DB: rayflow
      POSTGRES_USER: rayflow
      POSTGRES_PASSWORD: rayflow123
    ports:
      - "5433:5432"
    volumes:
      - rayflow_pgdata:/var/lib/postgresql/data
      - ./scripts/init-db.sql:/docker-entrypoint-initdb.d/init.sql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U rayflow"]
      interval: 5s
      timeout: 3s
      retries: 10

  redis:
    image: redis:7-alpine
    container_name: rayflow_redis_dev
    ports:
      - "6379:6379"
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  rayflow_pgdata:
  rayflow_m2:
```

---

## 核心页面规划

| 页面 | 功能 |
|------|------|
| **Dashboard** | 全局概览：集群状态、运行中任务数、资源使用率、告警统计 |
| **Flink Jobs** | 任务列表、提交（JAR/SQL）、停止、Savepoint 管理、日志查看、火焰图 |
| **Fluss Manager** | Fluss topic 管理、数据预览、consumer group 监控 |
| **Paimon Catalog** | Paimon 表管理、Schema 查看、Snapshot 管理、Compaction 状态 |
| **Clusters** | Flink 集群管理（Standalone/YARN/K8s）、集群健康状态 |
| **Projects** | 项目分组管理、JAR/SQL 文件上传管理 |
| **Settings** | 系统配置、用户管理、告警设置、Flink Home 配置 |
| **Login** | JWT 认证登录 |

---

## 提议的执行顺序

1. 创建项目根目录和基础文件（README, Makefile, .gitignore, LICENSE）
2. 搭建后端 Maven 多模块骨架 + Spring Boot 启动类
3. 搭建前端 admin（Vite + React + TS + Ant Design）
4. 搭建前端 website（Next.js 骨架）
5. 配置 Docker Compose 开发环境
6. 配置 Nginx 反代
7. 验证全链路：`make dev-up` 一键启动

## 验证计划

### 自动化验证
```bash
# 后端编译
cd backend && mvn clean compile

# 前端构建
cd frontend/admin && pnpm build
cd frontend/website && pnpm build
```

### 手动验证
- `make dev-up` 启动所有服务
- 浏览器访问 `localhost:8080` 看到 admin 管理后台（对齐 OwlApi 统一入口）
- 访问 `localhost:8080/health` 确认反代健康检查
- 访问 `localhost:3000/health` 确认后端直连健康检查
