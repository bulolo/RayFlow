# API 操作与审计约定

资源路径使用复数名词。查询、创建、更新和删除使用对应的 HTTP 方法，例如 `GET /api/data-sources`、`POST /api/data-sources` 和 `PUT /api/data-sources/{id}`。

不能用增删改查表达的命令使用 `POST`，动作放在资源或对象标识之后，采用小写短横线命名。例如 `/api/jobs:import`、`/api/jobs:validate-import`、`/api/data-sources/{id}:check` 和 `/api/jobs/{id}:start-async`。像作业版本、目录、配置或已启动的 SQL 调试结果这样的子资源，继续使用路径和相应的 HTTP 方法，例如 `GET /api/flink/sql-previews/{jobId}`。登录、退出和当前账号密码属于认证协议接口，保留 `/api/auth` 下的路径。

接口应通过 `@Operation` 提供操作摘要和稳定的 `operationId`。调整路径时，同步更新 OpenAPI、生成 SDK 和调用方。调用方使用 OpenAPI 中的当前路径。审计日志以摘要显示操作，按匹配的 MVC 路由识别资源，并记录实际请求路径。冒号动作不改变资源类型，子资源的 ID 来自子资源路径。权限判断也使用匹配的路由模板，避免把路径变量值当作操作。

工作空间审计记录启用审计的租户内的写入请求和命令。开放 API 以 API 密钥解析工作空间及审计主体。普通工作空间审计不涵盖平台级请求、登录及健康检查。历史记录保留当时存储的内容，能从路径确定的对象类型会在列表、详情及对象类型筛选中统一显示。
