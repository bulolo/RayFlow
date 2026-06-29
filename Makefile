# ==============================================================================
# Makefile - RayFlow 项目管理脚本
# ==============================================================================
# 支持环境: macOS, Linux
# 核心功能: 开发环境启停, 后端/前端构建, 代码生成
# ==============================================================================

.PHONY: help dev-init prod-init dev-up dev-down dev-build dev-logs dev-clean \
	build-backend build-admin build-website \
	run-backend run-admin run-website \
	gen-swagger gen-sdk sync-ce publish-ce-github set-version

# ------------------------------------------------------------------------------
# 基础配置
# ------------------------------------------------------------------------------
DEV_COMPOSE := docker compose -f docker-compose.dev.yml
OPENAPI_URL ?= http://localhost:3000/v3/api-docs

# ------------------------------------------------------------------------------
# 帮助信息
# ------------------------------------------------------------------------------
help:
	@echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
	@echo " 🐟 RayFlow - Flink/Fluss/Paimon 任务发布管理平台"
	@echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
	@echo ""
	@echo " 🛠️  [环境配置]"
	@echo "  make dev-init            初始化开发环境配置 (复制 .env.example)"
	@echo "  make prod-init           初始化生产环境配置"
	@echo ""
	@echo " 🛠️  [开发运行]"
	@echo "  make dev-up              启动全栈开发环境 (Docker Compose)"
	@echo "  make dev-down            停止开发环境"
	@echo "  make dev-build           构建开发环境镜像"
	@echo "  make dev-logs            查看开发环境日志"
	@echo "  make dev-clean           清理开发环境 (含数据卷)"
	@echo ""
	@echo " 🔨 [本地构建]"
	@echo "  make build-backend       编译后端 (Maven)"
	@echo "  make build-admin         构建前端 Admin"
	@echo "  make build-website       构建前端 Website"
	@echo ""
	@echo " 🚀 [本地运行]"
	@echo "  make run-backend         本地启动后端"
	@echo "  make run-admin           本地启动 Admin 前端"
	@echo "  make run-website         本地启动 Website"
	@echo "  make gen-swagger         从后端 /v3/api-docs 拉取 OpenAPI"
	@echo "  make gen-sdk             从 OpenAPI 生成 Admin TypeScript SDK"
	@echo ""
	@echo " 🚀 [版本管理]"
	@echo "  make set-version v=0.2.0 统一修改项目版本号 (pom.xml, package.json)"
	@echo ""
# ee-only:start
	@echo " 🚀 [开源同步]"
	@echo "  make sync-ce             将本地开发代码同步至开源 ce 分支"
	@echo "  make publish-ce-github   同步 origin/ce 代码到 GitHub 官方库"
	@echo ""
# ee-only:end

# ------------------------------------------------------------------------------
# 开发/生产环境初始化
# ------------------------------------------------------------------------------
dev-init:
	@echo "🔧 [RayFlow] 正在初始化开发环境配置..."
	@if [ ! -f "backend/.env" ]; then \
		cp backend/.env.example backend/.env; \
		echo "✅ 开发环境配置文件已生成: backend/.env"; \
	else \
		echo "💡 backend/.env 已存在，跳过拷贝。"; \
	fi

prod-init:
	@echo "🚀 [RayFlow] 正在初始化生产环境配置..."
	@if [ ! -f "deploy/.env" ]; then \
		cp backend/.env.example deploy/.env; \
		echo "✅ 生产环境配置文件已生成: deploy/.env"; \
	else \
		echo "💡 deploy/.env 已存在，跳过拷贝。"; \
	fi

# ------------------------------------------------------------------------------
# 开发环境 (Docker Compose)
# ------------------------------------------------------------------------------
dev-up: dev-init
	@echo "🐳 [DEV] 正在启动 RayFlow 开发环境..."
	@echo "    - 统一入口: http://localhost:8080"
	@echo "    - API(直连): http://localhost:3000"
	@echo "    - Admin(容器内): admin:8001"
	@echo "    - Postgres: localhost:5433"
	$(DEV_COMPOSE) up --build

dev-down:
	$(DEV_COMPOSE) down

dev-build:
	$(DEV_COMPOSE) build

dev-logs:
	$(DEV_COMPOSE) logs -f

dev-clean:
	$(DEV_COMPOSE) down -v --remove-orphans
	@echo "✅ 开发环境已清理"

# ------------------------------------------------------------------------------
# 本地构建
# ------------------------------------------------------------------------------
build-backend:
	cd backend && mvn clean package -DskipTests

build-admin:
	cd frontend/admin && pnpm install && pnpm build

build-website:
	cd frontend/website && pnpm install && pnpm build

# ------------------------------------------------------------------------------
# 本地运行
# ------------------------------------------------------------------------------
run-backend:
	cd backend && mvn -pl rayflow-server -am spring-boot:run

run-admin:
	cd frontend/admin && pnpm dev

run-website:
	cd frontend/website && pnpm dev

# ------------------------------------------------------------------------------
# 代码生成
# ------------------------------------------------------------------------------
gen-swagger:
	OPENAPI_URL=$(OPENAPI_URL) python3 scripts/generate_sdk.py --openapi-only

gen-sdk:
	OPENAPI_URL=$(OPENAPI_URL) python3 scripts/generate_sdk.py

set-version:
	@python3 scripts/version.py $(v)

# ee-only:start
sync-ce:
	@bash scripts/sync_ce.sh

publish-ce-github:
	@bash scripts/publish_ce_github.sh
# ee-only:end
