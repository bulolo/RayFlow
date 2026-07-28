# Pulse 许可证接入

RayFlow 企业版由 Pulse 统一签发和管理许可证。Pulse 为 `rayflow` 产品生成并加密保存私钥；
Backend 镜像内置 `pulse-agent`，由 agent 统一校验 license JWT、加密审计心跳并上传到 Pulse。

## 签发与部署

1. 在 Pulse 的 `rayflow` 产品中生成签发密钥，并立即导出加密产品备份；备份文件和恢复口令分开保管。
2. 在 Pulse 仓库执行 `make agent-sync-products`，把当前版本 `pulse-agent` 复制到 RayFlow 的 `backend/pulse-agent/` 构建目录；该目录只作为镜像构建输入，不提交到 Git。
3. 发布包含匹配版本 `pulse-agent` 的 RayFlow Backend 镜像。产品公钥由 Pulse Agent 的产品清单维护，不再写入 RayFlow Java 资源。
4. 在 Pulse 创建客户和 RayFlow 许可证，按需设置 features、有效期与可选 `installation_id`，然后导出 `signed_token`。
5. 配置并通过 Docker Compose 或 Helm 重建 Backend：

```ini
RAYFLOW_ENVIRONMENT=production
RAYFLOW_EDITION=enterprise
RAYFLOW_LICENSE_KEY=<Pulse 导出的 signed_token>
PULSE_HEARTBEAT_URL=https://pulse.example.com/api/rayflow/v1/telemetry/heartbeat
PULSE_HEARTBEAT_INTERVAL_SECONDS=240
PULSE_HEARTBEAT_TIMEOUT_SECONDS=30
```

RayFlow 首次初始化时生成独立 UUID，并在 `rf_system_meta` 中持久化为唯一 `installation_id`。
它与 CatWiki、OwlApi 使用相同的 UUID 格式规则，但不同产品不会共用同一个值。容器重建不会改变 ID；
删除数据库或数据库卷会生成新 ID，并使已绑定许可证失效。

## 企业功能授权

RayFlow 在后端强制校验许可证 feature，前端菜单隐藏不能替代授权：

| feature | 能力 |
| --- | --- |
| `platform_branding` | 修改平台名称、副标题、Logo 和开源信息展示 |
| `advanced_scheduler` | DAG 工作流管理、手动运行和定时触发 |
| `multi_tenant_admin` | 平台管理员跨工作空间查询、创建、修改和删除 |

许可证失效或过期后，不再接受这些 API 操作，也不会创建新的定时调度实例；已提交到 Flink 的作业不会被强制终止。

## 心跳范围

心跳采用 Pulse telemetry v1，包含版本、环境、installation ID、运行时、CPU、健康状态，
以及租户、用户、Flink 作业和调度工作流数量。Telemetry 原文提交给 Pulse Agent，由 Agent 使用 RSA-OAEP-SHA256 + AES-256-GCM 加密。
Pulse 不可访问不会影响本地已验签功能；Agent 不可用、许可证无效或过期会停用 EE 能力。

来源 IP 不由 RayFlow 自报，而是由 Pulse 从受信反向代理连接中提取。部署方应向客户明确该采集范围。
