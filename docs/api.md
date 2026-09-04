# RayFlow API

Base URL: `/api`

## 开放 API

开放 API 用于第三方系统受控读取或操作密钥所属工作空间的 Flink 作业。工作空间管理员需要先在“设置 → 开放 API”中开启功能，并为不同第三方系统创建独立密钥；每把密钥的明文仅在生成时显示一次。

```bash
curl -H 'X-RayFlow-API-Key: rfk_xxx' \
  'https://rayflow.example.com/api/open/v1/flink/jobs?jobType=SQL'
```

- `GET /open/v1/workspace`
- `GET /open/v1/flink/jobs`
- `POST /open/v1/flink/jobs/{jobId}:start`
- `POST /open/v1/flink/jobs/{jobId}:cancel`
- 请求头：`X-RayFlow-API-Key`
- 可选参数：`jobType=SQL` 或 `jobType=JAR`
- 密钥只对生成它的工作空间有效；服务端根据密钥自动确定工作空间
- 每个工作空间最多可创建 20 把密钥，密钥可单独吊销
- 关闭开放 API 后，该工作空间的所有密钥立即暂停生效；重新开启后，未吊销的密钥恢复使用

## Flink

- `GET /flink/jobs`
- `GET /flink/jobs/{id}`
- `POST /flink/jobs`
- `POST /flink/jobs:submit`
- `POST /flink/jobs/{id}:start`
- `PUT /flink/jobs/{id}`
- `POST /flink/jobs/{id}:cancel`
- `POST /flink/jobs/{id}:triggerSavepoint`
- `DELETE /flink/jobs/{id}`
- `GET /flink/runtimes`
- `POST /flink/runtimes`
- `POST /flink/runtimes/{id}:check`
- `GET /flink/jar-resources`
- `POST /flink/jar-resources`
- `POST /flink/jar-resources/upload`
- `POST /flink/sql:preview`
- `POST /flink/sql:validate`

## 任务编排

- `GET /scheduler/workflows`
- `POST /scheduler/workflows`
- `PUT /scheduler/workflows/{id}`
- `DELETE /scheduler/workflows/{id}`
- `PUT /scheduler/workflows/{id}/definition`
- `POST /scheduler/workflows/{id}:validate`
- `POST /scheduler/workflows/{id}:publish`
- `POST /scheduler/workflows/{id}:run`
- `GET /scheduler/executions`
- `GET /scheduler/executions/{id}/logs`
- `POST /scheduler/executions/{id}:cancel`

## 资源中心

- `GET /paimon/catalogs`
- `POST /paimon/catalogs`
- `POST /paimon/catalogs/{id}:check`
- `GET /fluss/clusters`
- `POST /fluss/clusters`
- `POST /fluss/clusters/{id}:check`
- `GET /fluss/topics`
- `POST /fluss/topics`
- `GET /starrocks/connections`
- `POST /starrocks/connections`
- `POST /starrocks/connections/{id}:check`

## 配置中心

- `GET /variables`
- `POST /variables`
- `GET /notification-channels`
- `POST /notification-channels`
- `GET /model-provider`
- `PUT /model-provider`
- `POST /model-provider/test`
