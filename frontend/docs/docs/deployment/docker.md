# Docker 开发环境

开发环境由 `docker-compose.dev.yml` 编排，包含后端、Admin、Nginx、PostgreSQL 和 Redis。

## 启动

```bash
make dev-up
```

该命令会先执行 `make dev-init`，在 `backend/.env` 不存在时从 `backend/.env.example` 生成本地配置。

## 服务拓扑

| 服务 | 容器 | 说明 |
| --- | --- | --- |
| backend | `rayflow_backend_dev` | Spring Boot API，容器内访问 PostgreSQL 和 Redis。 |
| admin | `rayflow_admin_dev` | Next.js 管理后台开发服务。 |
| nginx | `rayflow_nginx_dev` | 本地统一入口，监听 `localhost:8080`。 |
| postgres | `rayflow_postgres_dev` | PostgreSQL 16，宿主机端口 `5433`。 |
| redis | `rayflow_redis_dev` | Redis 7，宿主机端口 `6379`。 |

## 停止和清理

```bash
make dev-down
```

保留数据库卷。

```bash
make dev-clean
```

清理容器和数据卷，PostgreSQL 本地数据会丢失。

## 文档站

文档站默认不挂入开发 compose，可单独运行：

```bash
make run-docs
```

访问 `http://localhost:8003`。
