# 插件与开放 API

RayFlow 的扩展能力分为工作空间内置插件和版本化开放 API。两者都由后端实施租户隔离和权限检查。

## 内置插件

平台设置中的“插件市场”展示可用目录，配置中心的“插件”页负责把插件添加到当前工作空间。安装记录按工作空间保存，不会自动影响其他空间。

### 作业差异对比

`job-difference-comparison` 连接另一个 RayFlow 工作空间的开放 API，对比当前作业与来源环境中的 Flink SQL、JAR、Shell 和 StarRocks SQL 定义。Shell 比较脚本和工作目录，StarRocks SQL 比较 SQL、语句类型和结果断言；Flink 作业还比较运行资源和高级配置。

配置步骤：

1. 在来源工作空间启用开放 API，并为差异对比单独创建一把密钥。
2. 在目标工作空间添加“作业差异对比”插件。
3. 填写来源 RayFlow Base URL 和访问密钥；保存时系统自动识别并记录密钥所属工作空间。
4. 进入开发运维的运维视图查看差异。

来源接口最多返回 1000 个作业，可按 `jobType` 过滤。建议为差异对比使用独立命名密钥，便于单独轮换和吊销。

### RayFlow 作业迁移

从配置的来源工作空间选择作业，迁移时可选择已有作业的处理方式：

- **仅更新 SQL**：同目录同名的 SQL 作业只替换 SQL 内容，保留目标运行时、并行度、资源、依赖和告警配置。已有 JAR 作业需选择覆盖作业。
- **覆盖作业**：更新同目录同名作业的 SQL/JAR 定义与可迁移配置，使用所选目标运行时，保留作业 ID、历史版本和当前运行实例。

目标不存在的作业会使用所选运行时新建；一次选择可以同时包含新作业和已有作业。来源与目标作业类型必须一致，同名但目录不同的作业会报错。

迁移更新的是草稿，完成后检查并发布版本，再按需启动或重启上线。迁移和差异对比共用当前工作空间的来源开放 API 配置。

### StreamPark 迁移

`streampark-migration` 从 StreamPark 数据库读取作业定义，将作业、依赖和变量迁移到当前工作空间。

建议流程：

1. 使用只读数据库账号配置迁移来源并测试连接。
2. 加载来源作业列表，先选择少量作业预演。
3. 检查运行时映射、变量、JAR URI、Paimon Warehouse 和动态参数。
4. 执行迁移后，在 RayFlow 中逐个校验并发布，不要直接批量启动。

迁移是一次性配置转换，不会在两个系统之间建立持续同步。移除插件不会自动删除已经迁移的 RayFlow 作业。

## 开放 API

配置中心的“开放 API”按工作空间启停。每个工作空间最多创建 20 把密钥，密钥名称不可重复。

新建密钥以 `rfk_` 开头，后端保存鉴权摘要及加密后的完整值，拥有开放 API 管理权限的用户可在列表中再次查看和复制。旧版仅保存摘要的历史密钥无法还原完整值，需要重新创建并替换调用方配置。

每把有效密钥均可读取、启动、取消和查询当前工作空间中的 Flink 作业；如果授权包含高级调度功能，还可启动、取消和查询调度运行实例。

所有开放接口使用请求头：

```http
X-RayFlow-API-Key: rfk_xxx
```

### 读取作业

```bash
curl -fsS \
  -H 'X-RayFlow-API-Key: rfk_xxx' \
  'https://rayflow.example.com/api/open/v1/jobs?jobType=SQL'
```

返回的是带 `kind` 和 `schemaVersion` 的作业导出文档，不是普通分页列表。

### 启动和取消

```bash
curl -fsS -X POST \
  -H 'X-RayFlow-API-Key: rfk_xxx' \
  'https://rayflow.example.com/api/open/v1/jobs/123:start'

curl -fsS -X POST \
  -H 'X-RayFlow-API-Key: rfk_xxx' \
  'https://rayflow.example.com/api/open/v1/jobs/123:cancel'

curl -fsS \
  -H 'X-RayFlow-API-Key: rfk_xxx' \
  'https://rayflow.example.com/api/open/v1/jobs/123:status'

curl -fsS -X POST \
  -H 'X-RayFlow-API-Key: rfk_xxx' \
  'https://rayflow.example.com/api/open/v1/scheduler/workflows/10:start'

curl -fsS \
  -H 'X-RayFlow-API-Key: rfk_xxx' \
  'https://rayflow.example.com/api/open/v1/scheduler/executions/1001:status'

curl -fsS -X POST \
  -H 'X-RayFlow-API-Key: rfk_xxx' \
  'https://rayflow.example.com/api/open/v1/scheduler/executions/1001:cancel'
```

服务端根据访问密钥自动确定工作空间，无需在 URL 中传入工作空间标识。

## 安全与轮换

- 为每个调用方创建独立命名密钥，不要多人共享。
- 密钥只放在 Secret 管理系统或 CI 受保护变量中，不写入 URL、日志和仓库。
- 轮换时先创建新密钥、更新调用方并验证，再吊销旧密钥。
- 紧急情况下可关闭整个工作空间开放 API；关闭后所有密钥立即不可用于鉴权。
- 对外入口必须使用 HTTPS，并在反向代理层增加来源限制、速率限制和访问日志。

完整请求/响应模型以运行中后端的 OpenAPI 文档为准，入口见 [REST API](../api/rest)。

## 作业告警 @ 接收人

在作业的告警配置中选择渠道后，可在“@ 谁”填写一人或多人，多人使用逗号分隔，留空不 @。飞书填写 Open ID / User ID，企业微信填写 User ID，钉钉填写手机号或 User ID；这些是对应群成员的渠道身份标识，不是 RayFlow 用户名。通用 Webhook 会收到 `mentions` 数组，站内通知不提供群聊 @ 功能。

接收人和告警规则一样随作业发布版本保存，修改后需要重新发布；正在运行的旧版本仍使用原接收人。
