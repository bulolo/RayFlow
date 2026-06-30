# ==============================================================================
# Makefile - RayFlow 项目管理脚本
# ==============================================================================
# 支持环境: macOS, Linux
# 核心功能: 开发环境启停, 生产环境部署, 静态站点, 后端/前端构建, 代码生成
# ==============================================================================

.PHONY: help \
	check-dev-env dev-init dev-up dev-down dev-build dev-rebuild dev-restart dev-restart-backend dev-logs dev-logs-backend dev-clean \
	check-prod-env prod-init prod-up prod-up-build prod-down prod-rebuild prod-restart prod-logs prod-clean \
	prod-static-up prod-static-up-build prod-static-down prod-static-logs \
	build-backend build-admin build-docs build-website \
	run-backend run-admin run-docs run-website \
	gen-swagger gen-sdk init-test-paimon init-test-flink sync-ce publish-ce-github set-version

# ------------------------------------------------------------------------------
# 基础配置
# ------------------------------------------------------------------------------
DEV_COMPOSE := docker compose -f docker-compose.dev.yml
PROD_COMPOSE := docker compose --env-file deploy/.env -f deploy/docker-compose.yml
STATIC_COMPOSE := docker compose -f deploy/docker-compose.static.yml
OPENAPI_URL ?= http://localhost:3000/v3/api-docs
PAIMON_TEST_SQL ?= scripts/init-test-paimon.sql
FLINK_TEST_SQL ?= scripts/init-test-flink.sql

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
	@echo "  make dev-rebuild         重建并后台启动开发环境"
	@echo "  make dev-restart         重启开发环境所有服务"
	@echo "  make dev-restart-backend 仅重启后端服务"
	@echo "  make dev-logs            查看开发环境日志"
	@echo "  make dev-logs-backend    查看后端服务日志"
	@echo "  make dev-clean           清理开发环境 (含数据卷)"
	@echo ""
	@echo " 🚀 [生产环境]"
	@echo "  make prod-init           初始化生产环境配置"
	@echo "  make prod-up             启动生产集群 (拉取远端镜像)"
	@echo "  make prod-up-build       本地构建并启动生产集群"
	@echo "  make prod-rebuild        无缓存重新构建并启动生产环境"
	@echo "  make prod-down           停止生产集群"
	@echo "  make prod-restart        重启生产环境所有服务"
	@echo "  make prod-logs           查看生产环境日志"
	@echo "  make prod-clean          清理生产环境 (含数据卷，危险)"
	@echo ""
	@echo " 🌐 [静态站点]"
	@echo "  make prod-static-up       启动 Docs 文档站 + Website 官网 (拉取远端镜像)"
	@echo "  make prod-static-up-build 本地构建并启动 Docs 文档站 + Website 官网"
	@echo "  make prod-static-down     停止 Docs 文档站 + Website 官网"
	@echo "  make prod-static-logs     查看 Docs 文档站 + Website 官网日志"
	@echo ""
	@echo " 🔨 [本地构建]"
	@echo "  make build-backend       编译后端 (Maven)"
	@echo "  make build-admin         构建前端 Admin"
	@echo "  make build-docs          构建 Docs 文档站"
	@echo "  make build-website       构建前端 Website"
	@echo ""
	@echo " 🚀 [本地运行]"
	@echo "  make run-backend         本地启动后端"
	@echo "  make run-admin           本地启动 Admin 前端"
	@echo "  make run-docs            本地启动 Docs 文档站"
	@echo "  make run-website         本地启动 Website"
	@echo "  make gen-swagger         从后端 /v3/api-docs 拉取 OpenAPI"
	@echo "  make gen-sdk             从 OpenAPI 生成 Admin TypeScript SDK"
	@echo "  make init-test-paimon    初始化测试 Paimon Catalog 到目录管理"
	@echo "  make init-test-flink     初始化测试 Flink 集群到集群管理"
	@echo ""
	@echo " 🚀 [版本管理]"
	@echo "  make set-version v=0.0.1 统一修改项目版本号 (pom.xml, package.json)"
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
check-dev-env:
	@if [ ! -f "backend/.env" ]; then \
		echo "❌ [RayFlow] 错误: 未检测到开发环境配置文件 backend/.env"; \
		echo "💡 [RayFlow] 请先执行 'make dev-init' 生成配置文件。"; \
		exit 1; \
	fi

dev-init:
	@echo "🔧 [RayFlow] 正在初始化开发环境配置..."
	@if [ ! -f "backend/.env" ]; then \
		cp backend/.env.example backend/.env; \
		echo "✅ 开发环境配置文件已生成: backend/.env"; \
	else \
		echo "💡 backend/.env 已存在，跳过拷贝。"; \
	fi
	@if ! grep -q '^JWT_SECRET=' backend/.env; then \
		echo 'JWT_SECRET=rayflow-dev-jwt-secret-at-least-32-bytes' >> backend/.env; \
	elif grep -q '^JWT_SECRET=change-this-to-a-random-secret-at-least-32-bytes' backend/.env; then \
		sed -i.bak 's|^JWT_SECRET=.*|JWT_SECRET=rayflow-dev-jwt-secret-at-least-32-bytes|' backend/.env && rm -f backend/.env.bak; \
	fi
	@if ! grep -q '^RAYFLOW_ADMIN_USERNAME=' backend/.env; then \
		echo 'RAYFLOW_ADMIN_USERNAME=admin' >> backend/.env; \
	fi
	@if ! grep -q '^RAYFLOW_ADMIN_PASSWORD=' backend/.env; then \
		echo 'RAYFLOW_ADMIN_PASSWORD=admin123' >> backend/.env; \
	elif grep -q '^RAYFLOW_ADMIN_PASSWORD=change-me-before-start' backend/.env; then \
		sed -i.bak 's|^RAYFLOW_ADMIN_PASSWORD=.*|RAYFLOW_ADMIN_PASSWORD=admin123|' backend/.env && rm -f backend/.env.bak; \
	fi

check-prod-env:
	@if [ ! -f "deploy/.env" ]; then \
		echo "❌ [RayFlow] 未找到 deploy/.env，请先执行: make prod-init"; \
		exit 1; \
	fi

prod-init:
	@echo "🚀 [RayFlow] 正在初始化生产环境配置..."
	@if [ ! -f "deploy/.env" ]; then \
		cp backend/.env.example deploy/.env; \
		echo "✅ 生产环境配置文件已生成: deploy/.env"; \
	else \
		echo "💡 deploy/.env 已存在，跳过拷贝。"; \
	fi
	@if grep -q '^JWT_SECRET=change-this-to-a-random-secret-at-least-32-bytes' deploy/.env; then \
		sed -i.bak "s|^JWT_SECRET=.*|JWT_SECRET=$$(openssl rand -hex 32)|" deploy/.env && rm -f deploy/.env.bak; \
	elif ! grep -q '^JWT_SECRET=' deploy/.env; then \
		echo 'JWT_SECRET=change-this-to-a-random-secret-at-least-32-bytes' >> deploy/.env; \
		sed -i.bak "s|^JWT_SECRET=.*|JWT_SECRET=$$(openssl rand -hex 32)|" deploy/.env && rm -f deploy/.env.bak; \
	fi
	@if grep -q '^DB_PASSWORD=rayflow123' deploy/.env; then \
		sed -i.bak "s|^DB_PASSWORD=.*|DB_PASSWORD=$$(openssl rand -hex 16)|" deploy/.env && rm -f deploy/.env.bak; \
	fi
	@if ! grep -q '^RAYFLOW_ADMIN_USERNAME=' deploy/.env; then \
		echo 'RAYFLOW_ADMIN_USERNAME=admin' >> deploy/.env; \
	fi
	@if ! grep -q '^RAYFLOW_ADMIN_PASSWORD=' deploy/.env; then \
		echo 'RAYFLOW_ADMIN_PASSWORD=change-me-before-start' >> deploy/.env; \
	fi
	@echo "✅ JWT_SECRET 和 DB_PASSWORD 已自动随机生成。"
	@echo "⚠️  请在生产启动前修改 deploy/.env 中的 RAYFLOW_ADMIN_PASSWORD。"

# ------------------------------------------------------------------------------
# 开发环境 (Docker Compose)
# ------------------------------------------------------------------------------
dev-up: check-dev-env
	@echo "🐳 [DEV] 正在启动 RayFlow 开发环境..."
	@echo "    - 统一入口: http://localhost:8080"
	@echo "    - API(直连): http://localhost:3000"
	@echo "    - Admin(容器内): admin:8001"
	@echo "    - Docs: http://localhost:8003"
	@echo "    - Website: http://localhost:8004"
	@echo "    - Postgres: localhost:5433"
	$(DEV_COMPOSE) up --build

dev-down:
	@echo "🛑 [DEV] 正在停止 RayFlow 开发环境..."
	$(DEV_COMPOSE) down --remove-orphans

dev-build: check-dev-env
	@echo "🐳 [DEV] 正在构建 RayFlow 开发镜像..."
	$(DEV_COMPOSE) build

dev-rebuild: check-dev-env
	@echo "🔧 [DEV] 正在重建并后台启动 RayFlow 开发环境..."
	$(DEV_COMPOSE) up -d --build

dev-restart:
	$(DEV_COMPOSE) restart

dev-restart-backend:
	$(DEV_COMPOSE) restart backend

dev-logs:
	$(DEV_COMPOSE) logs -f

dev-logs-backend:
	$(DEV_COMPOSE) logs -f backend

dev-clean:
	@echo "🧹 [DEV] 正在尝试清理 RayFlow 开发环境..."
	@echo "⚠️  警告：此操作将删除开发环境容器和数据卷。"
	@read -p "您确定要继续吗？[y/N] " ans && [ $${ans:-N} = y ] || (echo "❌ 操作已取消"; exit 1)
	$(DEV_COMPOSE) down -v --remove-orphans
	@echo "✅ 开发环境已清理"

# ------------------------------------------------------------------------------
# 生产环境 (Docker Compose)
# ------------------------------------------------------------------------------
prod-up: check-prod-env
	@echo "🚀 [PROD] 正在启动 RayFlow 生产集群..."
	$(PROD_COMPOSE) pull
	$(PROD_COMPOSE) up -d
	@echo "✅ RayFlow 生产集群已启动"

prod-up-build: check-prod-env
	@echo "🚀 [PROD] 本地构建并启动 RayFlow 生产集群..."
	$(PROD_COMPOSE) up -d --build
	@echo "✅ RayFlow 生产集群已启动"

prod-rebuild: check-prod-env
	@echo "🔧 [PROD] 无缓存重新构建 RayFlow 生产环境..."
	$(PROD_COMPOSE) build --no-cache
	$(PROD_COMPOSE) up -d

prod-down: check-prod-env
	@echo "🛑 [PROD] 正在停止 RayFlow 生产集群..."
	$(PROD_COMPOSE) down --remove-orphans

prod-restart: check-prod-env
	$(PROD_COMPOSE) restart

prod-logs: check-prod-env
	$(PROD_COMPOSE) logs -f

prod-clean: check-prod-env
	@echo "🛑 [危险] 正在尝试清理 RayFlow 生产环境..."
	@echo "⚠️  警告：此操作将删除生产环境容器和数据卷。"
	@read -p "您确定要继续吗？[y/N] " ans && [ $${ans:-N} = y ] || (echo "❌ 操作已取消"; exit 1)
	$(PROD_COMPOSE) down -v --remove-orphans
	@echo "✅ 生产环境已清理"

# ------------------------------------------------------------------------------
# 静态站点 (Docs + Website)
# ------------------------------------------------------------------------------
prod-static-up:
	@echo "🌐 [STATIC] 正在启动 RayFlow Docs 文档站 + Website 官网..."
	$(STATIC_COMPOSE) pull
	$(STATIC_COMPOSE) up -d
	@echo "✅ RayFlow Docs 文档站 + Website 官网已启动"

prod-static-up-build:
	@echo "🌐 [STATIC] 本地构建并启动 RayFlow Docs 文档站 + Website 官网..."
	$(STATIC_COMPOSE) up -d --build
	@echo "✅ RayFlow Docs 文档站 + Website 官网已启动"

prod-static-down:
	@echo "🛑 [STATIC] 正在停止 RayFlow Docs 文档站 + Website 官网..."
	$(STATIC_COMPOSE) down

prod-static-logs:
	$(STATIC_COMPOSE) logs -f

# ------------------------------------------------------------------------------
# 本地构建
# ------------------------------------------------------------------------------
build-backend:
	cd backend && mvn clean package -DskipTests

build-admin:
	cd frontend/admin && pnpm install && pnpm build

build-docs:
	cd frontend/docs && pnpm install && pnpm docs:build

build-website:
	cd frontend/website && pnpm install && pnpm build

# ------------------------------------------------------------------------------
# 本地运行
# ------------------------------------------------------------------------------
run-backend:
	cd backend && set -a && . ./.env && set +a && mvn -pl rayflow-server -am spring-boot:run

run-admin:
	cd frontend/admin && pnpm dev

run-docs:
	cd frontend/docs && pnpm docs:dev --host 0.0.0.0 --port 8003

run-website:
	cd frontend/website && pnpm dev

# ------------------------------------------------------------------------------
# 代码生成
# ------------------------------------------------------------------------------
gen-swagger:
	OPENAPI_URL=$(OPENAPI_URL) python3 scripts/generate_sdk.py --openapi-only

gen-sdk:
	OPENAPI_URL=$(OPENAPI_URL) python3 scripts/generate_sdk.py

init-test-paimon:
	@echo "🪣 [Paimon] 正在初始化测试 Catalog 到目录管理..."
	@if ! $(DEV_COMPOSE) ps --status running --services | grep -q '^postgres$$'; then \
		echo "❌ [Paimon] Postgres 未运行，请先执行 make dev-up 或 make dev-rebuild"; \
		exit 1; \
	fi
	@if [ ! -f "$(PAIMON_TEST_SQL)" ]; then \
		echo "❌ [Paimon] 未找到 SQL 文件: $(PAIMON_TEST_SQL)"; \
		exit 1; \
	fi
	@$(DEV_COMPOSE) exec -T postgres psql -U rayflow -d rayflow < "$(PAIMON_TEST_SQL)"
	@echo "✅ [Paimon] 测试 Catalog 已初始化到目录管理"

init-test-flink:
	@echo "🚀 [Flink] 正在初始化测试 Flink 集群到集群管理..."
	@if ! $(DEV_COMPOSE) ps --status running --services | grep -q '^postgres$$'; then \
		echo "❌ [Flink] Postgres 未运行，请先执行 make dev-up 或 make dev-rebuild"; \
		exit 1; \
	fi
	@if [ ! -f "$(FLINK_TEST_SQL)" ]; then \
		echo "❌ [Flink] 未找到 SQL 文件: $(FLINK_TEST_SQL)"; \
		exit 1; \
	fi
	@$(DEV_COMPOSE) exec -T postgres psql -U rayflow -d rayflow < "$(FLINK_TEST_SQL)"
	@echo "✅ [Flink] 测试 Flink 集群已初始化到集群管理"

set-version:
	@python3 scripts/version.py $(v)

# ee-only:start
sync-ce:
	@bash scripts/sync_ce.sh

publish-ce-github:
	@bash scripts/publish_ce_github.sh
# ee-only:end
