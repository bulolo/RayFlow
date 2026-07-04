# 快速开始

## 前置要求

- Docker 20.10 或更高版本
- Docker Compose V2
- Make
- pnpm 10（仅本地单独运行前端时需要）

## 启动全栈开发环境

```bash
git clone https://github.com/bulolo/RayFlow.git
cd RayFlow

make dev-init
make dev-up
```

启动完成后访问：

| 服务 | 地址 |
| --- | --- |
| Admin 控制台 | `http://localhost:8080` |
| 文档站 | `http://localhost:8003` |
| 后端 API | `http://localhost:3000` |
| Flink Web UI | `http://localhost:8081` |
| Flink SQL Gateway | `http://localhost:8083` |
| RustFS S3 API | `http://localhost:9010` |
| RustFS Console | `http://localhost:9011` |
| PostgreSQL | `localhost:5433` |
| Redis | `localhost:6379` |

## 单独运行文档站

```bash
pnpm --dir frontend/docs install
pnpm --dir frontend/docs docs:dev
```

默认监听 `http://localhost:8003`。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `make dev-up` | 启动开发环境并输出聚合日志。 |
| `make dev-down` | 停止开发环境，保留数据卷。 |
| `make dev-clean` | 停止并清理数据卷。 |
| `make init-test` | 初始化本地测试数据。 |
| `make gen-sdk` | 从后端 OpenAPI 生成 Admin TypeScript SDK。 |
| `make build-docs` | 构建文档站静态产物。 |
