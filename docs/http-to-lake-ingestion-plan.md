# RayFlow HTTP 直写 Paimon

在开发视图创建一个 **Flink SQL 批作业**。SQL 用 `CREATE TEMPORARY TABLE` 声明 HTTP 源，再用 `INSERT INTO … SELECT` 写入 Paimon。任务调度引用这个作业。Flink 在作业内解析 HTTP 响应，Paimon 直接提交目标表文件和快照。

## 1. 手动创建 SAP 库存余额作业

本例按工厂 `1010` 和月份 `202611` 请求 SAP 库存余额，将结果写入测试表 `paimon_test.sap.ods_sap_balance_stock_poc`。下文包含完整作业 SQL。

也可以在「开发视图 → 作业 → 导入作业」上传 JSON 直接创建草稿。导入公共示例时，确认运行时指向测试环境，按前两步配置 Catalog 和变量，再发布并运行。[SAP 库存余额作业 JSON 示例](./rayflow-sap-stock-to-paimon-poc.example.json)

### 第一步 · 准备运行时和测试 Catalog

选择能访问 SAP HTTPS 接口和测试 Paimon 存储的 Flink 运行时。本例使用 **REST 提交**，连接器随 RayFlow SQL Runner 加载。执行身份需要对测试仓库有建库、建表和写入权限。

下方 SQL 已写出完整的 `CREATE CATALOG`。这里使用与本地 Paimon 浏览器相同的 warehouse，在独立的 `sap` 数据库创建验证表。导入后在作业编辑器中确认测试仓库地址，将 `<TEST_S3_ACCESS_KEY>` 和 `<TEST_S3_SECRET_KEY>` 替换为测试仓库凭据，并将 `http.url` 改为实际 SAP CPI 接口。如果由管理员预先建库建表，可在作业中移除 `CREATE DATABASE` 和目标表的 `CREATE TABLE`。

### 第二步 · 在开发视图填写变量

打开同一工作空间的「开发视图 → 变量」，填写以下变量。Basic Auth 的用户名和密码就在变量的**值**里填写。

| 变量名 | 值 | SQL 引用位置 |
| --- | --- | --- |
| `SAP_HTTP_USERNAME` | SAP Basic Auth 实际账号 | `http.auth.username` |
| `SAP_HTTP_PASSWORD` | SAP Basic Auth 实际密码 | `http.auth.password` |

RayFlow 按文本展开普通变量，展开后的认证值会进入提交给 Flink 的 SQL。如果账号或密码含单引号，变量值中用两个连续单引号表示一个单引号，Flink 解析后会还原。当前变量加密尚未交付，试点使用专用测试凭据。TaskManager 生成 Basic Auth 请求头，Basic Auth 要求 HTTPS。

### 第三步 · 粘贴 SQL 并发布

在开发视图新建 **Flink SQL** 作业，名称填 `sap-stock-to-paimon-poc`，描述填「按工厂和月份同步 SAP 库存余额」，标签可填 `sap`、`http`。运行模式选 **批处理（BATCH）**，提交方式选 **REST**，选择第一步准备的运行时。粘贴以下 SQL，保存并发布。

```sql
SET 'execution.runtime-mode' = 'batch';

-- 试点先手动补跑，避免任务失败后自动重复发起 POST。
SET 'restart-strategy.type' = 'none';

CREATE CATALOG IF NOT EXISTS paimon_test WITH (
    'type' = 'paimon',
    'warehouse' = 's3://rayflow-artifacts/lakehouse/default',
    's3.endpoint' = 'http://rustfs:9000',
    's3.path.style.access' = 'true',
    's3.access-key' = '<TEST_S3_ACCESS_KEY>',
    's3.secret-key' = '<TEST_S3_SECRET_KEY>'
);

CREATE DATABASE IF NOT EXISTS paimon_test.sap;

CREATE TEMPORARY TABLE sap_stock_http (
    MATNR STRING,
    MAKTX STRING,
    WERKS STRING,
    NAME1 STRING,
    MTART STRING,
    MTBEZ STRING,
    LGORT STRING,
    LGOBE STRING,
    CHARG STRING,
    MEINS STRING,
    LABST DECIMAL(20, 3),
    UMLME DECIMAL(20, 3),
    INSME DECIMAL(20, 3),
    EINME DECIMAL(20, 3),
    SPEME DECIMAL(20, 3),
    RETME DECIMAL(20, 3)
) WITH (
    'connector' = 'rayflow-http-batch',
    'http.url' = 'https://sap-cpi.example.com/http/prd/query_balance_stock',
    'http.method' = 'POST',
    'http.request.headers' = '{"Content-Type":"application/json"}',
    'http.auth.type' = 'basic',
    'http.auth.username' = '${SAP_HTTP_USERNAME}',
    'http.auth.password' = '${SAP_HTTP_PASSWORD}',
    'http.response.status' = '200',
    'http.request.body' = '{"IT_WERKS":[{"VALUE":"1010"}],"I_MON":"202611"}',
    'http.response.success.path' = '$.E_CODE',
    'http.response.success.value' = '"S"',
    'http.response.records.path' = '$.ET_RETURN'
);

CREATE TABLE IF NOT EXISTS paimon_test.sap.ods_sap_balance_stock_poc (
    I_MON STRING NOT NULL,
    MATNR STRING NOT NULL,
    MAKTX STRING,
    WERKS STRING NOT NULL,
    NAME1 STRING,
    MTART STRING,
    MTBEZ STRING,
    LGORT STRING NOT NULL,
    LGOBE STRING,
    CHARG STRING NOT NULL,
    MEINS STRING,
    LABST DECIMAL(20, 3),
    UMLME DECIMAL(20, 3),
    INSME DECIMAL(20, 3),
    EINME DECIMAL(20, 3),
    SPEME DECIMAL(20, 3),
    RETME DECIMAL(20, 3),
    PRIMARY KEY (I_MON, WERKS, MATNR, LGORT, CHARG) NOT ENFORCED
) WITH (
    'bucket' = '1'
);

INSERT INTO paimon_test.sap.ods_sap_balance_stock_poc
    (I_MON, MATNR, MAKTX, WERKS, NAME1, MTART, MTBEZ, LGORT, LGOBE,
     CHARG, MEINS, LABST, UMLME, INSME, EINME, SPEME, RETME)
SELECT '202611', MATNR, MAKTX, WERKS, NAME1, MTART, MTBEZ, LGORT, LGOBE,
       COALESCE(CHARG, ''), MEINS, LABST, UMLME, INSME, EINME, SPEME, RETME
FROM sap_stock_http;
```

试点假定同一工厂和月份下，物料、库位和批次能唯一标识一行。SQL 将 `CHARG` 的 NULL 归一为无批次空串。正式采用此规则前，需确认 SAP 的空批次含义、主键是否需要增加维度，以及六个库存数量字段的精度。

### 第四步 · 手动运行并核对

1. 在作业工具栏手动运行已发布版本。到「运行日志」确认 Flink 状态为 `FINISHED`。
2. 在可查询同一个测试仓库的引擎执行下方 SQL。在 Paimon 浏览器中选择同一 warehouse 对应的 Catalog，展开 `sap` 数据库。执行查询时，将第一段 `paimon_test` 换成查询引擎里对应的 Catalog 名称。
3. 对照此次 SAP 响应的 `ET_RETURN` 核对行数和六项库存数量合计。首次使用空测试表更容易核对。同一工厂和月份有历史数据时，未在本次响应中出现的旧主键仍会保留。
4. 手动验证后，在「任务调度」增加一个 Flink 批作业节点并引用该作业，手动触发工作流一次。核对后再配置周期；每次调度提交使用当时最新的已发布版本。

换月份时，同步修改请求体的 `I_MON`、写入 SQL 的月份列和对账查询条件。换工厂时，修改请求体的 `IT_WERKS` 与对账条件。

```sql
SELECT
    COUNT(*) AS row_count,
    SUM(LABST) AS labst_total,
    SUM(UMLME) AS umlme_total,
    SUM(INSME) AS insme_total,
    SUM(EINME) AS einme_total,
    SUM(SPEME) AS speme_total,
    SUM(RETME) AS retme_total
FROM paimon_test.sap.ods_sap_balance_stock_poc
WHERE WERKS = '1010' AND I_MON = '202611';
```

工厂 `1010`、月份 `202611` 的历史 SAP 样本返回 HTTP 200、`E_CODE=S`，`ET_RETURN` 含 **946 条记录、16 个字段**。教程 SQL 已通过本地模拟 SAP 响应验证，Flink 作业达到 `FINISHED`，Paimon 快照读回 2 行，`LABST` 合计为 `24.690`。真实 SAP 直写测试表仍需按上述步骤手动验收，以当次响应对账。

### 失败与补跑

- HTTP 请求、业务状态或响应结构校验失败时，作业报错。补跑前先确认上一轮终态和目标表提交情况。提交超时或取消时，用 Flink Job ID 核对作业，在确认上一轮已结束后再补跑。
- 用相同工厂和月份补跑会重新查询 SAP。同一主键按本次响应更新。若业务要求清理本次未返回的旧行，需要另行定义按工厂和月份替换的数据范围。
- 试点保留单一调度入口，同一工厂和月份一次运行一批。首次验证时关闭调度节点自动重试，确认查询型 POST 可以重复调用后再启用。

## 2. 通用 HTTP Source 用法

| 场景 | SQL 选项 |
| --- | --- |
| 读取公开 GET 接口的顶层数组 | 填写 `'connector' = 'rayflow-http-batch'` 和 `http.url`。默认 GET、无认证，记录路径为 `$`。 |
| URL 带筛选参数 | GET 和 POST 都可填 `'http.request.query' = '{"category":"books","limit":10}'`。参数名和值自动进行 URL 编码。数组值展开为同名参数，例如 `status=open&status=hold`。 |
| POST JSON | `http.method=POST`，`http.request.body` 填 JSON。用 `http.request.headers` 设置 `Content-Type` 等请求头。认证使用上文的 `http.auth.*` 选项。 |
| 响应结构 | `http.response.records.path` 接受 `$` 或点分路径，如 `$.data.items`。默认读取 JSON 数组，单对象用 `http.response.records.mode=object`。JSON 中缺少的可空字段会解析为 NULL。 |
| 校验结果 | 默认接受 HTTP 2xx，可用 `http.response.status` 指定一个 2xx 状态码。业务状态的路径和值需成对配置，状态值采用 JSON 标量。 |
| 空结果 | 空数组默认报错，设 `http.response.empty-policy=allow` 可允许零行成功。缺失记录路径仍会报错。 |
| 超时与大小 | `http.connect.timeout` 默认 10 秒，`http.request.timeout` 默认 30 秒，`http.response.max-bytes` 默认 8 MiB 并同时限制传输和解压后的响应大小，`http.response.max-rows` 默认 100,000 行。 |

有界 Source 在每次任务尝试中请求一次，收齐并校验整批响应后输出。SQL Gateway 提交时，Gateway 和执行集群需要加载同一版本的连接器 JAR。当前每次请求读取一份 JSON 响应，分页、大批量响应和增量采集需按接口协议另行设计。[Flink 依赖管理](./flink-dependency-management.md) · [Kubernetes Session 提交方式](./kubernetes-session.md)

## 3. 已验证的 learning 示例

在默认工作空间打开 `learning/flink`。两个作业都向 Countries GraphQL API 发起只读查询，URL 和请求参数直接写在 SQL 中。[完整的示例 SQL](../backend/rayflow-server/src/main/resources/bootstrap/learning-demo.sql) · [Countries API](https://github.com/trevorblades/countries)

要创建自己的作业，在「新建作业」选择 **Flink SQL**、**批处理**和 **REST**，然后在「作业模板 → HTTP 数据采集」选择 **HTTP GET 直写 Paimon** 或 **HTTP POST 直写 Paimon**。模板提供完整 SQL，包含各自的目标表。套用后可修改接口参数、Catalog 和目标表。

### GET 读取目录

作业 `learning-http-get-to-paimon` 把查询放在 URL 的 `query` 参数里，读取 `$.data.countries` 并写入 `learning.http_get_countries`。

```sql
'http.request.query' = '{"query":"query AllCountries { countries { code name continent { code name } } }"}'
```

从 `learning.http_get_countries` 实际读回 **250 条国家和地区记录**。按代码排序，前三条如下。

| country_code | country_name | continent_code | continent_name |
| --- | --- | --- | --- |
| AD | Andorra | EU | Europe |
| AE | United Arab Emirates | AS | Asia |
| AF | Afghanistan | AS | Asia |

### POST 按洲查询

作业 `learning-http-post-to-paimon` 把查询和筛选值 `EU` 放进 JSON 请求体，读取 `$.data.countries` 并写入 `learning.http_post_europe_countries`。请求里的 `variables` 是 GraphQL 的参数对象，值在 SQL 中直接填写。

```json
{
  "query": "query EuropeanCountries($continent: String!) { countries(filter: {continent: {eq: $continent}}) { code name continent { code name } } }",
  "variables": {"continent": "EU"}
}
```

从 `learning.http_post_europe_countries` 实际读回 **53 条欧洲记录**。按代码排序，前三条如下。

| country_code | country_name | continent_code | continent_name |
| --- | --- | --- | --- |
| AD | Andorra | EU | Europe |
| AL | Albania | EU | Europe |
| AT | Austria | EU | Europe |

两个作业均达到 `FINISHED`。POST 的 53 条记录与 GET 表中 `continent_code = 'EU'` 的子集逐行一致。
