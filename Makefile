# ==============================================================================
# Makefile - RayFlow 项目管理脚本
# ==============================================================================
# 支持环境: macOS, Linux
# 核心功能: 开发环境启停, 生产环境部署, 静态站点, 后端/前端构建, 代码生成
# ==============================================================================

.PHONY: help \
	check-dev-env dev-init dev-up dev-down dev-build dev-rebuild dev-restart dev-restart-backend dev-logs dev-logs-backend dev-clean dev-purge \
	check-prod-env prod-init prod-up prod-upgrade prod-up-build prod-down prod-rebuild prod-restart prod-logs prod-clean \
	prod-static-up prod-static-up-build prod-static-down prod-static-logs \
	setup-flink-paimon prepare-flink-runtime verify-flink-libs verify-flink-paimon-matrix mirror-flink-base-image \
	build-backend build-admin build-docs build-website \
	run-backend run-admin run-docs run-website \
	format check-admin check-website check-docs check-backend check-worker check-all \
	gen-swagger gen-sdk init init-system-artifacts setup-default setup-dev setup-prod migrate-reset migrate-streampark-jobs backfill-k8s-sql-paimon-hadoop-dependency \
	migration-verify mint-license dev-license prod-license sync-ce publish-ce-github publish-ee-images set-version

# ------------------------------------------------------------------------------
# 基础配置
# ------------------------------------------------------------------------------
DEV_COMPOSE := docker compose --env-file backend/.env -f docker-compose.dev.yml
PROD_COMPOSE := docker compose --env-file deploy/.env -f deploy/docker-compose.yml
STATIC_COMPOSE := docker compose --env-file deploy/.env -f deploy/docker-compose.static.yml
SETUP_TARGET ?=
ifneq ($(strip $(SETUP_TARGET)),)
ifeq ($(filter $(SETUP_TARGET),dev prod),)
$(error SETUP_TARGET 仅支持 dev 或 prod，当前值: $(SETUP_TARGET))
endif
endif
setup_target = $(if $(strip $(SETUP_TARGET)),$(strip $(SETUP_TARGET)),$(1))
setup_compose = $(if $(filter dev,$(1)),$(DEV_COMPOSE),$(PROD_COMPOSE))
setup_compose_file = $(if $(filter dev,$(1)),docker-compose.dev.yml,deploy/docker-compose.yml)
setup_env_file = $(if $(filter dev,$(1)),backend/.env,deploy/.env)
setup_env_check = $(if $(filter dev,$(1)),check-dev-env,check-prod-env)
SETUP_DEV_TARGET = $(call setup_target,dev)
SETUP_DEFAULT_TARGET = $(call setup_target,dev)
SETUP_PROD_TARGET = $(call setup_target,prod)
INIT_SYSTEM_TARGET = $(call setup_target,dev)
MIGRATE_STREAMPARK_TARGET = $(call setup_target,dev)
OPENAPI_URL ?= http://localhost:3000/v3/api-docs
# ee-only:start
DEFAULT_LICENSE_FEATURES ?= platform_branding,advanced_scheduler,multi_tenant_admin
# ee-only:end
DEV_SQL ?= scripts/setup-dev.sql
DEFAULT_SQL ?= scripts/setup-default.sql
PROD_SQL ?= scripts/setup-prod.sql
RESET_DEV_SQL ?= scripts/reset-dev-workspace.sql
MAVEN ?= mvn
BACKEND_JAVA_HOME ?= $(shell /usr/libexec/java_home -v 17 2>/dev/null || true)
RUNTIME_MANIFEST = backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties
runtime_manifest_value = $(shell awk -F= '$$1 == "$(1)" { print substr($$0, length("$(1)") + 2); exit }' $(RUNTIME_MANIFEST))
RAYFLOW_FLINK_VERSION ?= $(call runtime_manifest_value,flink.version)
RAYFLOW_PAIMON_VERSION ?= $(call runtime_manifest_value,paimon.version)
RAYFLOW_FLINK_CDC_VERSION ?= $(call runtime_manifest_value,flink-cdc.version)
RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION ?= $(call runtime_manifest_value,flink-kafka.version)
RAYFLOW_MYSQL_DRIVER_VERSION ?= $(call runtime_manifest_value,mysql-driver.version)
RAYFLOW_FLINK_HADOOP_SHADED_VERSION ?= $(call runtime_manifest_value,flink-hadoop-shaded.version)
RAYFLOW_FLINK_LIB_DIR ?= deploy/docker/flink/custom-lib
PREVIEW_CALLBACK_BASE_URL ?= http://host.docker.internal:3000
PROD_FLINK_REST_URL ?= http://192.168.103.230:8081
PROD_FLINK_SQL_GATEWAY_URL ?= $(patsubst %:8081,%:8083,$(PROD_FLINK_REST_URL))
AUTO_K8S_S3_ENDPOINT ?= 1
PROD_FLINK_VERSION ?= $(RAYFLOW_FLINK_VERSION)
DEFAULT_FLINK_VERSION ?= $(RAYFLOW_FLINK_VERSION)
DEFAULT_K8S_IMAGE ?= 192.168.103.162:8088/rayflow/flink:$(RAYFLOW_FLINK_VERSION)
DEFAULT_IMAGE_REGISTRY_URL ?= http://192.168.103.162:8088
DEFAULT_IMAGE_REGISTRY_NAMESPACE ?= rayflow
DEFAULT_IMAGE_REGISTRY_USERNAME ?= share
DEFAULT_IMAGE_REGISTRY_PASSWORD ?= Share2026
FORCE ?= 0
CLEAN_STALE ?= 1
SETUP_FLINK_PAIMON_INTERACTIVE ?= auto
SETUP_FLINK_PAIMON_HAS_VERSION_ARG := $(filter command line,$(origin RAYFLOW_FLINK_VERSION) $(origin RAYFLOW_PAIMON_VERSION) $(origin RAYFLOW_FLINK_CDC_VERSION) $(origin RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION) $(origin RAYFLOW_MYSQL_DRIVER_VERSION) $(origin RAYFLOW_FLINK_HADOOP_SHADED_VERSION))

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
	@echo "  make setup-flink-paimon  下载并校验内置 Flink/Paimon 运行依赖"
	@echo "  make prepare-flink-runtime 校验 Standalone 运行时级依赖源"
	@echo "  make mirror-flink-base-image 同步 Flink 基础镜像到内部镜像仓库"
	@echo "  make verify-flink-libs   校验 deploy/docker/flink/custom-lib 下的 JAR"
	@echo "  make verify-flink-paimon-matrix 校验 Flink 2.x + Paimon 1.x 可用矩阵"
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
	@echo "  make dev-clean           清理开发环境业务数据卷 (保留 Maven 缓存)"
	@echo "  make dev-purge           彻底清理开发环境 (包含 Maven 缓存)"
	@echo ""
	@echo " 🚀 [生产环境]"
	@echo "  make prod-init           初始化生产环境配置"
	@echo "  make prod-up             启动生产集群 (拉取远端镜像)"
	@echo "  make prod-upgrade        拉取锁定版本、滚动更新并等待健康"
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
	@echo " [代码质量]"
	@echo "  make format              自动修复可格式化代码 (Admin/Website ESLint --fix)"
	@echo "  make check-admin         检查 Admin 前端 (lint + typecheck)"
	@echo "  make check-website       检查 Website 前端 (lint + typecheck)"
	@echo "  make check-docs          检查 Docs 文档站构建"
	@echo "  make check-backend       检查后端编译与迁移规范"
	@echo "  make check-all           全量检查 (后端 + Admin + Website + Docs + diff 空白)"
	@echo ""
	@echo " 🚀 [本地运行]"
	@echo "  make run-backend         本地启动后端"
	@echo "  make run-admin           本地启动 Admin 前端"
	@echo "  make run-docs            本地启动 Docs 文档站"
	@echo "  make run-website         本地启动 Website"
	@echo "  make gen-swagger         从后端 /v3/api-docs 拉取 OpenAPI"
	@echo "  make gen-sdk             从 OpenAPI 生成 Admin TypeScript SDK"
# ee-only:start
	@echo "  make dev-license         签发开发 EE 授权并写入 backend/.env"
	@echo "  make prod-license PRIVATE_KEY=... 签发生产 EE 授权并写入 deploy/.env"
# ee-only:end
	@echo "  make init                重新校验并修复系统必要 Artifact"
	@echo "  make init-system-artifacts 重新同步系统 Artifact（首次启动会自动处理）"
	@echo "  make setup-default      为默认工作空间初始化 K8s 运行时、镜像仓库和 Learning 示例"
	@echo "  make setup-dev          初始化开发工作空间数据"
	@echo "  make setup-prod         初始化生产工作空间、基础资源和运行时"
	@echo "  make setup-{default,dev,prod} SETUP_TARGET={dev,prod} 指定数据写入目标"
	@echo "  make migrate-streampark-jobs                  迁移 StreamPark 作业到开发/测试 Compose 的 dev 工作空间"
	@echo "  make migrate-streampark-jobs SETUP_TARGET=prod 迁移 StreamPark 作业到生产 Compose 的 dev 工作空间"
	@echo "  make backfill-k8s-sql-paimon-hadoop-dependency SETUP_TARGET=prod 补齐已迁移 K8s SQL Paimon 作业的 Hadoop 依赖"
	@echo "    只预览不写入: 在上述命令后添加 DRY_RUN=1"
	@echo "  make migration-verify    校验数据库迁移规范与脚本边界"
	@echo ""
	@echo " 🚀 [版本管理]"
	@echo "  make set-version v=1.0.6 统一修改项目版本号"
	@echo ""
# ee-only:start
	@echo " 🚀 [开源同步]"
	@echo "  make sync-ce             将本地开发代码同步至开源 ce 分支"
	@echo "  make publish-ce-github   同步 origin/ce 代码到 GitHub 官方库"
	@echo "  make publish-ee-images   从干净工作区构建并推送 EE 镜像 (可选 s=backend v=1.0.0)"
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
	@AUTO_K8S_S3_ENDPOINT="$(AUTO_K8S_S3_ENDPOINT)" bash scripts/init_compose_env.sh backend/.env dev

check-prod-env:
	@if [ ! -f "deploy/.env" ]; then \
		echo "❌ [RayFlow] 未找到 deploy/.env，请先执行: make prod-init"; \
		exit 1; \
	fi
	@if ! grep -Eq '^RAYFLOW_DB_PASSWORD=.+$$' deploy/.env; then \
		echo "❌ [RayFlow] deploy/.env 缺少 RAYFLOW_DB_PASSWORD，请先执行: make prod-init"; \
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
	@AUTO_K8S_S3_ENDPOINT="$(AUTO_K8S_S3_ENDPOINT)" bash scripts/init_compose_env.sh deploy/.env prod
	@echo "✅ 生产环境配置已生成，模板及现有凭据均保持不变。"
	@echo "💡 RustFS 使用官方端口 9000/9001；默认自动配置 API 内网监听，Console 仅监听 127.0.0.1。"

# ee-only:start
mint-license:
	@python3 scripts/mint_license.py \
		$(if $(PRIVATE_KEY),--private-key "$(PRIVATE_KEY)",) \
		--customer "$(or $(CUSTOMER),RayFlow Dev)" \
		--features "$(or $(FEATURES),$(DEFAULT_LICENSE_FEATURES))" \
		--ttl-days $(or $(TTL_DAYS),365)

dev-license:
	@if [ ! -f "backend/.env" ]; then \
		echo "❌ [RayFlow] 错误: 未检测到开发环境配置文件 backend/.env，请先执行 'make dev-init'。"; \
		exit 1; \
	fi
	@echo "🔑 [RayFlow] 正在签发开发 EE 授权并写入 backend/.env..."
	@python3 scripts/mint_license.py \
		$(if $(PRIVATE_KEY),--private-key "$(PRIVATE_KEY)",) \
		--customer "$(or $(CUSTOMER),RayFlow Dev)" \
		--features "$(or $(FEATURES),$(DEFAULT_LICENSE_FEATURES))" \
		--ttl-days $(or $(TTL_DAYS),365) \
		--env-file backend/.env >/dev/null
	@echo "✅ [RayFlow] 开发授权已写入 backend/.env，并已设置为 enterprise。"
	@echo "💡 如使用 Docker Compose，请执行: docker compose --env-file backend/.env -f docker-compose.dev.yml up -d --force-recreate backend"

prod-license:
	@if [ ! -f "deploy/.env" ]; then \
		echo "❌ [RayFlow] 错误: 未检测到生产环境配置文件 deploy/.env，请先执行 'make prod-init'。"; \
		exit 1; \
	fi
	@echo "🔑 [RayFlow] 正在签发生产 EE 授权并写入 deploy/.env..."
	@python3 scripts/mint_license.py \
		$(if $(PRIVATE_KEY),--private-key "$(PRIVATE_KEY)",) \
		--require-private-key \
		--customer "$(or $(CUSTOMER),RayFlow Prod)" \
		--features "$(or $(FEATURES),$(DEFAULT_LICENSE_FEATURES))" \
		--ttl-days $(or $(TTL_DAYS),365) \
		--env-file deploy/.env >/dev/null
	@echo "✅ [RayFlow] 生产授权已写入 deploy/.env，并已设置为 enterprise。"
# ee-only:end

# ------------------------------------------------------------------------------
# 开发环境 (Docker Compose)
# ------------------------------------------------------------------------------
setup-flink-paimon:
	@SETUP_FLINK_PAIMON_INTERACTIVE="$(if $(SETUP_FLINK_PAIMON_HAS_VERSION_ARG),0,$(SETUP_FLINK_PAIMON_INTERACTIVE))" FORCE="$(FORCE)" CLEAN_STALE="$(CLEAN_STALE)" $(if $(filter command line,$(origin RAYFLOW_FLINK_VERSION)),RAYFLOW_FLINK_VERSION="$(RAYFLOW_FLINK_VERSION)",) $(if $(filter command line,$(origin RAYFLOW_PAIMON_VERSION)),RAYFLOW_PAIMON_VERSION="$(RAYFLOW_PAIMON_VERSION)",) $(if $(filter command line,$(origin RAYFLOW_FLINK_CDC_VERSION)),RAYFLOW_FLINK_CDC_VERSION="$(RAYFLOW_FLINK_CDC_VERSION)",) $(if $(filter command line,$(origin RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION)),RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION="$(RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION)",) $(if $(filter command line,$(origin RAYFLOW_MYSQL_DRIVER_VERSION)),RAYFLOW_MYSQL_DRIVER_VERSION="$(RAYFLOW_MYSQL_DRIVER_VERSION)",) $(if $(filter command line,$(origin RAYFLOW_FLINK_HADOOP_SHADED_VERSION)),RAYFLOW_FLINK_HADOOP_SHADED_VERSION="$(RAYFLOW_FLINK_HADOOP_SHADED_VERSION)",) $(if $(filter command line,$(origin RAYFLOW_FLINK_LIB_DIR)),RAYFLOW_FLINK_LIB_DIR="$(RAYFLOW_FLINK_LIB_DIR)",) bash scripts/setup_flink_paimon_libs.sh
	@RAYFLOW_FLINK_LIB_DIR="$(RAYFLOW_FLINK_LIB_DIR)" bash scripts/prepare_flink_runtime.sh

prepare-flink-runtime:
	@WRITE_ENV=0 FORCE=0 CLEAN_STALE=1 SETUP_FLINK_PAIMON_INTERACTIVE=0 RAYFLOW_FLINK_LIB_DIR="$(RAYFLOW_FLINK_LIB_DIR)" bash scripts/setup_flink_paimon_libs.sh
	@RAYFLOW_FLINK_LIB_DIR="$(RAYFLOW_FLINK_LIB_DIR)" bash scripts/prepare_flink_runtime.sh

verify-flink-libs:
	@WRITE_ENV=0 FORCE=0 CLEAN_STALE=0 RAYFLOW_FLINK_VERSION="$(RAYFLOW_FLINK_VERSION)" RAYFLOW_PAIMON_VERSION="$(RAYFLOW_PAIMON_VERSION)" RAYFLOW_FLINK_CDC_VERSION="$(RAYFLOW_FLINK_CDC_VERSION)" RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION="$(RAYFLOW_FLINK_KAFKA_CONNECTOR_VERSION)" RAYFLOW_MYSQL_DRIVER_VERSION="$(RAYFLOW_MYSQL_DRIVER_VERSION)" RAYFLOW_FLINK_HADOOP_SHADED_VERSION="$(RAYFLOW_FLINK_HADOOP_SHADED_VERSION)" RAYFLOW_FLINK_LIB_DIR="$(RAYFLOW_FLINK_LIB_DIR)" bash scripts/setup_flink_paimon_libs.sh

verify-flink-paimon-matrix:
	@bash scripts/verify_flink_paimon_matrix.sh

mirror-flink-base-image:
	@bash scripts/mirror_flink_base_image.sh

dev-up: check-dev-env prepare-flink-runtime
	@echo "🐳 [DEV] 正在启动 RayFlow 开发环境..."
	@echo "    - 统一控制台 (Nginx): http://localhost:8080"
	@echo "    - 后端 API (Spring):  http://localhost:3000"
	@echo "    - Flink 控制台 (REST): http://localhost:8081"
	@echo "    - Flink SQL Gateway:  http://localhost:8083"
	@RUSTFS_API_BIND=$$(awk -F= '/^RAYFLOW_RUSTFS_API_BIND=/{print $$2}' backend/.env | tail -n 1); \
	 RUSTFS_API_PORT=$$(awk -F= '/^RAYFLOW_RUSTFS_API_PORT=/{print $$2}' backend/.env | tail -n 1); \
	 RUSTFS_CONSOLE_PORT=$$(awk -F= '/^RAYFLOW_RUSTFS_CONSOLE_PORT=/{print $$2}' backend/.env | tail -n 1); \
	 echo "    - 对象存储 API (S3):   http://localhost:$${RUSTFS_API_PORT:-9000} (监听: $${RUSTFS_API_BIND:-0.0.0.0}，控制台: http://localhost:$${RUSTFS_CONSOLE_PORT:-9001})"
	@echo "    - 文档站点 (Docs):     http://localhost:8003"
	@echo "    - 官网门户 (Website):  http://localhost:8004 (需要使用: make dev-up-website 启动)"
	@echo "    - 数据库 (Postgres):   localhost:5433"
	@echo "    - 缓存数据库 (Redis):  localhost:6379"
	@$(MAKE) --no-print-directory dev-standalone-runtime-hint
	$(DEV_COMPOSE) up --build

dev-down:
	@echo "🛑 [DEV] 正在停止 RayFlow 开发环境..."
	$(DEV_COMPOSE) down --remove-orphans

dev-build: check-dev-env
	@echo "🐳 [DEV] 正在构建 RayFlow 开发镜像..."
	$(DEV_COMPOSE) build

dev-rebuild: check-dev-env prepare-flink-runtime
	@echo "🔧 [DEV] 正在重建并后台启动 RayFlow 开发环境..."
	$(DEV_COMPOSE) up -d --build
	@$(MAKE) --no-print-directory dev-standalone-runtime-hint

dev-restart: prepare-flink-runtime
	$(DEV_COMPOSE) restart
	@$(MAKE) --no-print-directory dev-standalone-runtime-hint

dev-standalone-runtime-hint:
	@echo "💡 [DEV] setup-dev 的 standalone 默认按运行时级依赖处理。"
	@echo "   内置 Compose 会挂载 $(abspath $(RAYFLOW_FLINK_LIB_DIR))，在容器内生成 /opt/flink/lib/rayflow，并用 symlink 启用 S3 Plugin。"
	@echo "   如使用 setup-dev 登记的外部 Standalone，请同步 $(abspath $(RAYFLOW_FLINK_LIB_DIR))/rayflow/ 到 <FLINK_HOME>/lib/rayflow/。"

dev-restart-backend:
	$(DEV_COMPOSE) restart backend

dev-logs:
	$(DEV_COMPOSE) logs -f

dev-logs-backend:
	$(DEV_COMPOSE) logs -f backend

dev-clean:
	@echo "🧹 [DEV] 正在尝试清理 RayFlow 开发环境..."
	@echo "⚠️  警告：此操作将删除开发环境容器和业务数据卷，保留 Maven 依赖缓存。"
	@read -p "您确定要继续吗？[y/N] " ans && [ $${ans:-N} = y ] || (echo "❌ 操作已取消"; exit 1)
	@volumes="$$(docker inspect rayflow_postgres_dev rayflow_rustfs_dev rayflow_worker_dev --format '{{range .Mounts}}{{if eq .Type "volume"}}{{.Name}} {{end}}{{end}}' 2>/dev/null | tr '\n' ' ')"; \
	if [ -z "$$volumes" ]; then \
		volumes="rayflow_pgdata rayflow_rustfs_data rayflow_worker_docker_data rayflow_worker_state_data"; \
	fi; \
	$(DEV_COMPOSE) down --remove-orphans; \
	for volume in $$volumes; do \
		case "$$volume" in *m2*) continue ;; esac; \
		docker volume rm "$$volume" >/dev/null 2>&1 || true; \
	done
	@echo "✅ 开发环境已清理"

dev-purge:
	@echo "🧨 [DEV] 正在尝试彻底清理 RayFlow 开发环境..."
	@echo "⚠️  警告：此操作将删除开发环境容器、业务数据卷和 Maven 依赖缓存。"
	@read -p "您确定要继续吗？[y/N] " ans && [ $${ans:-N} = y ] || (echo "❌ 操作已取消"; exit 1)
	$(DEV_COMPOSE) down -v --remove-orphans
	@echo "✅ 开发环境已彻底清理"

# ------------------------------------------------------------------------------
# 生产环境 (Docker Compose)
# ------------------------------------------------------------------------------
prod-up: check-prod-env prepare-flink-runtime
	@echo "🚀 [PROD] 正在启动 RayFlow 生产集群..."
	$(PROD_COMPOSE) pull backend admin worker
	$(PROD_COMPOSE) up -d --remove-orphans --wait
	@echo "✅ RayFlow 生产集群已启动"
	@$(MAKE) --no-print-directory prod-standalone-runtime-hint

prod-upgrade: check-prod-env prepare-flink-runtime
	@echo "⬆️  [PROD] 正在升级 RayFlow 生产集群..."
	$(PROD_COMPOSE) pull backend admin worker
	$(PROD_COMPOSE) up -d --remove-orphans --wait
	@echo "✅ RayFlow 生产集群升级完成，所有服务已通过健康检查"
	@$(MAKE) --no-print-directory prod-standalone-runtime-hint

prod-up-build: check-prod-env prepare-flink-runtime
	@echo "🚀 [PROD] 本地构建并启动 RayFlow 生产集群..."
	$(PROD_COMPOSE) up -d --build --remove-orphans --wait
	@echo "✅ RayFlow 生产集群已启动"
	@$(MAKE) --no-print-directory prod-standalone-runtime-hint

prod-rebuild: check-prod-env prepare-flink-runtime
	@echo "🔧 [PROD] 无缓存重新构建 RayFlow 生产环境..."
	$(PROD_COMPOSE) build --no-cache
	$(PROD_COMPOSE) up -d --remove-orphans --wait
	@$(MAKE) --no-print-directory prod-standalone-runtime-hint

prod-down: check-prod-env
	@echo "🛑 [PROD] 正在停止 RayFlow 生产集群..."
	$(PROD_COMPOSE) down --remove-orphans

prod-restart: check-prod-env prepare-flink-runtime
	$(PROD_COMPOSE) restart
	@$(MAKE) --no-print-directory prod-standalone-runtime-hint

prod-standalone-runtime-hint:
	@echo "💡 [PROD] setup-prod 的 standalone 默认按运行时级依赖处理。"
	@echo "   内置 Compose 会挂载 $(abspath $(RAYFLOW_FLINK_LIB_DIR))，在容器内生成 /opt/flink/lib/rayflow。"
	@echo "   如使用外部 Standalone，请同步 $(abspath $(RAYFLOW_FLINK_LIB_DIR))/rayflow/ 到 <FLINK_HOME>/lib/rayflow/。"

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
prod-static-up: check-prod-env
	@echo "🌐 [STATIC] 正在启动 RayFlow Docs 文档站 + Website 官网..."
	$(STATIC_COMPOSE) pull
	$(STATIC_COMPOSE) up -d
	@echo "✅ RayFlow Docs 文档站 + Website 官网已启动"

prod-static-up-build: check-prod-env
	@echo "🌐 [STATIC] 本地构建并启动 RayFlow Docs 文档站 + Website 官网..."
	$(STATIC_COMPOSE) up -d --build
	@echo "✅ RayFlow Docs 文档站 + Website 官网已启动"

prod-static-down: check-prod-env
	@echo "🛑 [STATIC] 正在停止 RayFlow Docs 文档站 + Website 官网..."
	$(STATIC_COMPOSE) down

prod-static-logs: check-prod-env
	$(STATIC_COMPOSE) logs -f

# ------------------------------------------------------------------------------
# 本地构建
# ------------------------------------------------------------------------------
build-backend:
	@if [ -n "$(BACKEND_JAVA_HOME)" ]; then \
		export JAVA_HOME="$(BACKEND_JAVA_HOME)"; \
		export PATH="$$JAVA_HOME/bin:$$PATH"; \
	fi; \
	cd backend && $(MAVEN) clean package -DskipTests

build-admin:
	cd frontend/admin && pnpm install && pnpm build

build-docs:
	cd frontend/docs && pnpm install && pnpm build

build-website:
	cd frontend/website && pnpm install && pnpm build

# ------------------------------------------------------------------------------
# 代码质量
# ------------------------------------------------------------------------------
format:
	@echo "[Format] Fixing Admin frontend issues..."
	@if [ -d "frontend/admin/node_modules" ]; then \
		cd frontend/admin && pnpm format; \
	else \
		echo "[WARN] frontend/admin/node_modules 未安装，跳过 Admin 格式化"; \
	fi
	@echo "[Format] Fixing Website frontend issues..."
	@if [ -d "frontend/website/node_modules" ]; then \
		cd frontend/website && pnpm format; \
	else \
		echo "[WARN] frontend/website/node_modules 未安装，跳过 Website 格式化"; \
	fi
	@echo "[Format] Done"

check-admin:
	@echo "[Admin] Running lint + typecheck + tests + build..."
	cd frontend/admin && pnpm check && pnpm build

check-website:
	@echo "[Website] Running lint + typecheck + build..."
	@if [ -d "frontend/website" ]; then \
		cd frontend/website && pnpm check && pnpm build; \
	else \
		echo "[Website] Directory frontend/website not found, skipping check-website"; \
	fi

check-docs:
	@echo "[Docs] Building docs..."
	cd frontend/docs && pnpm build

check-backend:
	@echo "[Backend] Compiling and testing backend..."
	@if command -v "$(MAVEN)" >/dev/null 2>&1; then \
		if [ -n "$(BACKEND_JAVA_HOME)" ]; then \
			export JAVA_HOME="$(BACKEND_JAVA_HOME)"; \
			export PATH="$$JAVA_HOME/bin:$$PATH"; \
		fi; \
		cd backend && $(MAVEN) -q test; \
	elif command -v docker >/dev/null 2>&1; then \
		echo "[WARN] 未找到本机 Maven，改用 dev backend 容器执行编译和测试"; \
		$(DEV_COMPOSE) run --rm --no-deps backend mvn -q test; \
	else \
		echo "[ERROR] [Backend] 未找到 Maven 命令: $(MAVEN)，且 Docker 不可用"; \
		echo "[HINT] 请先安装 Maven，或执行 make check-all MAVEN=/path/to/mvn"; \
		exit 1; \
	fi
	@echo "[Backend] Checking Flyway migration rules..."
	$(MAKE) migration-verify

check-worker:
	@echo "[Worker] Running gofmt + tests..."
	@if command -v go >/dev/null 2>&1; then \
		test -z "$$(gofmt -l worker)"; \
		cd worker && go test ./...; \
	else \
		echo "[ERROR] [Worker] 未找到 Go 命令"; \
		exit 1; \
	fi

check-all:
	@echo "[RayFlow] Running full checks..."
	$(MAKE) check-backend
	$(MAKE) check-worker
	$(MAKE) check-admin
	$(MAKE) check-website
	$(MAKE) check-docs
	@echo "[Git] Checking diff whitespace..."
	git diff --check
	@echo "[RayFlow] Full checks passed"

# ------------------------------------------------------------------------------
# 本地运行
# ------------------------------------------------------------------------------
run-backend:
	@if [ -n "$(BACKEND_JAVA_HOME)" ]; then \
		export JAVA_HOME="$(BACKEND_JAVA_HOME)"; \
		export PATH="$$JAVA_HOME/bin:$$PATH"; \
	fi; \
	cd backend && $(MAVEN) -pl rayflow-flink-sql-runner -am package -DskipTests
	@if [ -n "$(BACKEND_JAVA_HOME)" ]; then \
		export JAVA_HOME="$(BACKEND_JAVA_HOME)"; \
		export PATH="$$JAVA_HOME/bin:$$PATH"; \
	fi; \
	cd backend && set -a && . ./.env && set +a && \
		RAYFLOW_DB_HOST=$${LOCAL_RAYFLOW_DB_HOST:-localhost} \
		RAYFLOW_DB_PORT=$${LOCAL_RAYFLOW_DB_PORT:-5433} \
		RAYFLOW_REDIS_HOST=$${LOCAL_RAYFLOW_REDIS_HOST:-localhost} \
		RAYFLOW_REDIS_PORT=$${LOCAL_RAYFLOW_REDIS_PORT:-6379} \
		$(MAVEN) -pl rayflow-server -am spring-boot:run -Dspring-boot.run.arguments="--rayflow.preview.callback-base-url=$(PREVIEW_CALLBACK_BASE_URL)"

run-admin:
	cd frontend/admin && pnpm dev

run-docs:
	cd frontend/docs && pnpm dev --host 0.0.0.0 --port 8003

run-website:
	cd frontend/website && pnpm dev

# ------------------------------------------------------------------------------
# 代码生成
# ------------------------------------------------------------------------------
gen-swagger:
	OPENAPI_URL=$(OPENAPI_URL) python3 scripts/generate_sdk.py --openapi-only

gen-sdk:
	OPENAPI_URL=$(OPENAPI_URL) python3 scripts/generate_sdk.py

init: init-system-artifacts

init-system-artifacts:
	@SETUP_TARGET="$(INIT_SYSTEM_TARGET)" bash scripts/init_system_artifacts.sh

setup-default: $(call setup_env_check,$(SETUP_DEFAULT_TARGET))
	@echo "🏠 [RayFlow] 正在初始化默认工作空间 K8s 运行时、镜像仓库和 Learning 示例 (目标: $(SETUP_DEFAULT_TARGET))..."
	@if ! $(call setup_compose,$(SETUP_DEFAULT_TARGET)) ps --status running --services | grep -q '^postgres$$'; then \
		if [ "$(SETUP_DEFAULT_TARGET)" = "dev" ]; then \
			echo "❌ [RayFlow] 开发 Postgres 未运行，请先执行 make dev-up 或 make dev-rebuild"; \
		else \
			echo "❌ [RayFlow] 生产 Postgres 未运行，请先执行 make prod-up 或 make prod-upgrade"; \
		fi; \
		exit 1; \
	fi
	@if [ ! -f "$(DEFAULT_SQL)" ]; then \
		echo "❌ [RayFlow] 未找到 SQL 文件: $(DEFAULT_SQL)"; \
		exit 1; \
	fi
	@$(call setup_compose,$(SETUP_DEFAULT_TARGET)) exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 \
		-v flink_version="$(DEFAULT_FLINK_VERSION)" \
		-v k8s_image="$(DEFAULT_K8S_IMAGE)" \
		-v registry_url="$(DEFAULT_IMAGE_REGISTRY_URL)" \
		-v registry_namespace="$(DEFAULT_IMAGE_REGISTRY_NAMESPACE)" \
		-v registry_username="$(DEFAULT_IMAGE_REGISTRY_USERNAME)" \
		-v registry_password="$(DEFAULT_IMAGE_REGISTRY_PASSWORD)" \
		-U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < "$(DEFAULT_SQL)"
	@echo "✅ [RayFlow] 默认工作空间 K8s 运行时、镜像仓库和 Learning 示例已初始化 (目标: $(SETUP_DEFAULT_TARGET))"

setup-dev: $(call setup_env_check,$(SETUP_DEV_TARGET))
	@echo "🧪 [RayFlow] 正在初始化开发工作空间数据 (目标: $(SETUP_DEV_TARGET))..."
	@if ! $(call setup_compose,$(SETUP_DEV_TARGET)) ps --status running --services | grep -q '^postgres$$'; then \
		if [ "$(SETUP_DEV_TARGET)" = "dev" ]; then \
			echo "❌ [RayFlow] 开发 Postgres 未运行，请先执行 make dev-up 或 make dev-rebuild"; \
		else \
			echo "❌ [RayFlow] 生产 Postgres 未运行，请先执行 make prod-up 或 make prod-upgrade"; \
		fi; \
		exit 1; \
	fi
	@if [ ! -f "$(DEV_SQL)" ]; then \
		echo "❌ [RayFlow] 未找到 SQL 文件: $(DEV_SQL)"; \
		exit 1; \
	fi
	@RAYFLOW_TZ=$$(awk -F= '/^RAYFLOW_TIMEZONE=/{print $$2}' $(call setup_env_file,$(SETUP_DEV_TARGET)) | tail -n 1); \
	$(call setup_compose,$(SETUP_DEV_TARGET)) exec -T postgres sh -c 'PGOPTIONS="-c client_min_messages=warning -c TimeZone=UTC -c rayflow.timezone='"$${RAYFLOW_TZ:-UTC}"'" psql -q -v ON_ERROR_STOP=1 -v flink_version='"'"'$(DEFAULT_FLINK_VERSION)'"'"' -v k8s_image='"'"'$(DEFAULT_K8S_IMAGE)'"'"' -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < "$(DEV_SQL)"
	@echo "🔁 [RayFlow] 正在迁移 StreamPark 开发作业..."
	@STREAMPARK_SOURCE_ENV=TEST DOLPHINSCHEDULER_SOURCE_ENV=TEST TARGET_TENANT_SLUG=dev TARGET_ALERT_CHANNEL_NAME=企业微信测试 $(MAKE) --no-print-directory migrate-streampark-jobs SETUP_TARGET=$(SETUP_DEV_TARGET)
	@RAYFLOW_TZ=$$(awk -F= '/^RAYFLOW_TIMEZONE=/{print $$2}' $(call setup_env_file,$(SETUP_DEV_TARGET)) | tail -n 1); \
	LAKE_WEB_TARGET_ENV=TEST RAYFLOW_TARGET_TENANT_SLUG=dev RAYFLOW_DEBEZIUM_CONNECTOR_NAME="debezium connect" python3 scripts/migrate_lake_web_debezium_deployments.py | $(call setup_compose,$(SETUP_DEV_TARGET)) exec -T postgres sh -c 'PGOPTIONS="-c client_min_messages=warning -c TimeZone=UTC -c rayflow.timezone='"$${RAYFLOW_TZ:-UTC}"'" psql -q -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'
	@RAYFLOW_TZ=$$(awk -F= '/^RAYFLOW_TIMEZONE=/{print $$2}' $(call setup_env_file,$(SETUP_DEV_TARGET)) | tail -n 1); \
	LAKE_WEB_TARGET_ENV=TEST RAYFLOW_TARGET_TENANT_SLUG=dev RAYFLOW_STARROCKS_CONNECTION_NAME=starrocks python3 scripts/migrate_lake_web_starrocks_deployments.py | $(call setup_compose,$(SETUP_DEV_TARGET)) exec -T postgres sh -c 'PGOPTIONS="-c client_min_messages=warning -c TimeZone=UTC -c rayflow.timezone='"$${RAYFLOW_TZ:-UTC}"'" psql -q -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'
	@echo "✅ [RayFlow] 开发工作空间数据已初始化 (目标: $(SETUP_DEV_TARGET))；外部 standalone 已登记为运行时级依赖处理"
	@$(MAKE) --no-print-directory dev-standalone-runtime-hint

setup-prod: $(call setup_env_check,$(SETUP_PROD_TARGET))
	@echo "🏭 [RayFlow] 正在初始化生产工作空间、基础资源和运行时 (目标: $(SETUP_PROD_TARGET))..."
	@if ! $(call setup_compose,$(SETUP_PROD_TARGET)) ps --status running --services | grep -q '^postgres$$'; then \
		if [ "$(SETUP_PROD_TARGET)" = "dev" ]; then \
			echo "❌ [RayFlow] 开发 Postgres 未运行，请先执行 make dev-up 或 make dev-rebuild"; \
		else \
			echo "❌ [RayFlow] 生产 Postgres 未运行，请先执行 make prod-up 或 make prod-upgrade"; \
		fi; \
		exit 1; \
	fi
	@if [ ! -f "$(PROD_SQL)" ]; then \
		echo "❌ [RayFlow] 未找到 SQL 文件: $(PROD_SQL)"; \
		exit 1; \
	fi
	@RAYFLOW_TZ=$$(awk -F= '/^RAYFLOW_TIMEZONE=/{print $$2}' $(call setup_env_file,$(SETUP_PROD_TARGET)) | tail -n 1); \
	$(call setup_compose,$(SETUP_PROD_TARGET)) exec -T postgres sh -c 'PGOPTIONS="-c client_min_messages=warning -c TimeZone=UTC -c rayflow.timezone='"$${RAYFLOW_TZ:-UTC}"'" psql -q -v ON_ERROR_STOP=1 -v runtime_url='"'"'$(PROD_FLINK_REST_URL)'"'"' -v runtime_gateway_url='"'"'$(PROD_FLINK_SQL_GATEWAY_URL)'"'"' -v flink_version='"'"'$(PROD_FLINK_VERSION)'"'"' -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < "$(PROD_SQL)"
	@echo "🔁 [RayFlow] 正在迁移 StreamPark 生产作业..."
	@STREAMPARK_SOURCE_ENV=PROD DOLPHINSCHEDULER_SOURCE_ENV=PROD TARGET_TENANT_SLUG=prod TARGET_ALERT_CHANNEL_NAME=企业微信生产 TARGET_CDC_CLUSTER_NAME=k8s-cdc $(MAKE) --no-print-directory migrate-streampark-jobs SETUP_TARGET=$(SETUP_PROD_TARGET)
	@RAYFLOW_TZ=$$(awk -F= '/^RAYFLOW_TIMEZONE=/{print $$2}' $(call setup_env_file,$(SETUP_PROD_TARGET)) | tail -n 1); \
	LAKE_WEB_TARGET_ENV=PROD RAYFLOW_TARGET_TENANT_SLUG=prod RAYFLOW_DEBEZIUM_CONNECTOR_NAME="debezium connect" python3 scripts/migrate_lake_web_debezium_deployments.py | $(call setup_compose,$(SETUP_PROD_TARGET)) exec -T postgres sh -c 'PGOPTIONS="-c client_min_messages=warning -c TimeZone=UTC -c rayflow.timezone='"$${RAYFLOW_TZ:-UTC}"'" psql -q -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'
	@RAYFLOW_TZ=$$(awk -F= '/^RAYFLOW_TIMEZONE=/{print $$2}' $(call setup_env_file,$(SETUP_PROD_TARGET)) | tail -n 1); \
	LAKE_WEB_TARGET_ENV=PROD RAYFLOW_TARGET_TENANT_SLUG=prod RAYFLOW_STARROCKS_CONNECTION_NAME=starrocks python3 scripts/migrate_lake_web_starrocks_deployments.py | $(call setup_compose,$(SETUP_PROD_TARGET)) exec -T postgres sh -c 'PGOPTIONS="-c client_min_messages=warning -c TimeZone=UTC -c rayflow.timezone='"$${RAYFLOW_TZ:-UTC}"'" psql -q -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'
	@echo "✅ [RayFlow] 生产工作空间及资源已初始化 (目标: $(SETUP_PROD_TARGET))，运行时: standalone ($(PROD_FLINK_REST_URL))，SQL Gateway: $(PROD_FLINK_SQL_GATEWAY_URL)，依赖处理: 运行时级"
	@$(MAKE) --no-print-directory prod-standalone-runtime-hint

migrate-reset:
	@echo "🧹 [RayFlow] Resetting dev workspace data..."
	@if ! $(DEV_COMPOSE) ps --status running --services | grep -q '^postgres$$'; then \
		echo "❌ [RayFlow] Postgres is not running. Please run make dev-up first."; \
		exit 1; \
	fi
	$(DEV_COMPOSE) exec -T postgres psql -q -U rayflow -d rayflow < "$(RESET_DEV_SQL)"
	@$(MAKE) setup-dev
	@echo "✅ [RayFlow] Database reset completed"

migrate-streampark-jobs:
	@echo "[StreamPark] Target: $(MIGRATE_STREAMPARK_TARGET); PostgreSQL service: postgres ($(call setup_compose_file,$(MIGRATE_STREAMPARK_TARGET))); target workspace slug: $${TARGET_TENANT_SLUG:-dev}"
	@echo "[StreamPark] Migrating batch tagged jobs to RayFlow warehouse groups..."
	@SOURCE_TAG=batch \
		RAYFLOW_PG_COMPOSE_ENV_FILE="$(call setup_env_file,$(MIGRATE_STREAMPARK_TARGET))" \
		RAYFLOW_PG_COMPOSE_FILE="$(call setup_compose_file,$(MIGRATE_STREAMPARK_TARGET))" \
		TARGET_TENANT_SLUG=$${TARGET_TENANT_SLUG:-dev} \
		TARGET_JOB_GROUP_PREFIX=$${TARGET_BATCH_JOB_GROUP_PREFIX:-} \
		TARGET_CLUSTER_NAME=$${TARGET_BATCH_CLUSTER_NAME:-standalone} \
		TARGET_RUNTIME_MODE=BATCH \
		TARGET_SUBMIT_TYPE=$${TARGET_BATCH_SUBMIT_TYPE:-SQL_GATEWAY} \
		TARGET_EXECUTION_MODE=$${TARGET_BATCH_EXECUTION_MODE:-standalone} \
		SCHEDULER_WORKFLOW_ON_CONFLICT=$${SCHEDULER_WORKFLOW_ON_CONFLICT:-update} \
		REPORT_PATH=tmp/streampark-batch-migration-report.json \
		DRY_RUN=$${DRY_RUN:-0} \
		python3 scripts/migrate_streampark_jobs.py
	@echo "[StreamPark] Migrating stream tagged jobs to RayFlow warehouse groups with k8s runtime..."
	@SOURCE_TAG=stream \
		RAYFLOW_PG_COMPOSE_ENV_FILE="$(call setup_env_file,$(MIGRATE_STREAMPARK_TARGET))" \
		RAYFLOW_PG_COMPOSE_FILE="$(call setup_compose_file,$(MIGRATE_STREAMPARK_TARGET))" \
		TARGET_TENANT_SLUG=$${TARGET_TENANT_SLUG:-dev} \
		TARGET_JOB_GROUP_PREFIX=$${TARGET_STREAM_JOB_GROUP_PREFIX:-} \
		TARGET_CLUSTER_NAME=$${TARGET_STREAM_CLUSTER_NAME:-k8s} \
		TARGET_RUNTIME_MODE=STREAMING \
		TARGET_SUBMIT_TYPE=$${TARGET_STREAM_SUBMIT_TYPE:-K8S_APPLICATION} \
		TARGET_EXECUTION_MODE=$${TARGET_STREAM_EXECUTION_MODE:-k8s-application} \
		SCHEDULER_WORKFLOW_ON_CONFLICT=$${SCHEDULER_WORKFLOW_ON_CONFLICT:-update} \
		REPORT_PATH=tmp/streampark-stream-migration-report.json \
		DRY_RUN=$${DRY_RUN:-0} \
		python3 scripts/migrate_streampark_jobs.py
	@$(MAKE) --no-print-directory backfill-k8s-sql-paimon-hadoop-dependency SETUP_TARGET=$(MIGRATE_STREAMPARK_TARGET)

backfill-k8s-sql-paimon-hadoop-dependency: $(call setup_env_check,$(MIGRATE_STREAMPARK_TARGET))
	@echo "[StreamPark] Backfilling K8s SQL Paimon Hadoop dependency (target: $(MIGRATE_STREAMPARK_TARGET))..."
	@$(call setup_compose,$(MIGRATE_STREAMPARK_TARGET)) exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < scripts/backfill-k8s-sql-paimon-hadoop-dependency.sql

migration-verify:
	@./scripts/verify_migration_rules.sh

set-version:
	@python3 scripts/version.py $(v)

# ee-only:start
sync-ce:
	@bash scripts/sync_ce.sh

publish-ce-github:
	@bash scripts/publish_ce_github.sh

publish-ee-images:
	@VERSION="$${VERSION:-$(v)}" bash scripts/publish_ee_images.sh $(s)
# ee-only:end
