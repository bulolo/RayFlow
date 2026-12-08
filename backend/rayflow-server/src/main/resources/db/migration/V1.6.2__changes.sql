-- Build the RayFlow variable reference in SQL so Flyway stores it verbatim.
INSERT INTO rf_job_template (
    job_type, template_name, template_category, description, job_tags, content, sort_order, status
)
VALUES
(
    'SQL', 'HTTP GET 直写 Paimon', 'HTTP 数据采集',
    '批处理、REST 提交。通过 URL 查询参数读取国家和地区，写入 Paimon。',
    'flink,http,get,paimon,batch',
    $sql$
-- 新建 Flink SQL 作业时选择批处理和 REST 提交。
-- 在其他工作空间使用时，请确认 Catalog 变量可用，并按需改成测试库和目标表。
SET 'execution.runtime-mode' = 'batch';

$sql$ || '$' || '{rayflow-paimon-catalog}' || $sql$

CREATE DATABASE IF NOT EXISTS learning;

CREATE TEMPORARY TABLE countries_response (
  code STRING,
  name STRING,
  continent ROW<code STRING, name STRING>
) WITH (
  'connector' = 'rayflow-http-batch',
  'http.url' = 'https://countries.trevorblades.com/',
  'http.method' = 'GET',
  'http.request.query' = '{"query":"query AllCountries { countries { code name continent { code name } } }"}',
  'http.response.records.path' = '$.data.countries'
);

CREATE TABLE IF NOT EXISTS learning.http_template_get_countries (
  country_code STRING,
  country_name STRING,
  continent_code STRING,
  continent_name STRING,
  PRIMARY KEY (country_code) NOT ENFORCED
) WITH ('bucket' = '1');

INSERT INTO learning.http_template_get_countries
SELECT code, name, continent.code, continent.name FROM countries_response;
$sql$,
    10, 'ACTIVE'
),
(
    'SQL', 'HTTP POST 直写 Paimon', 'HTTP 数据采集',
    '批处理、REST 提交。通过 JSON 请求体查询欧洲国家和地区，写入 Paimon。',
    'flink,http,post,paimon,batch',
    $sql$
-- 新建 Flink SQL 作业时选择批处理和 REST 提交。
-- 在其他工作空间使用时，请确认 Catalog 变量可用，并按需改成测试库和目标表。
-- POST 请求体中的 GraphQL query 按洲代码查询已有数据。EU 表示欧洲。
SET 'execution.runtime-mode' = 'batch';

$sql$ || '$' || '{rayflow-paimon-catalog}' || $sql$

CREATE DATABASE IF NOT EXISTS learning;

CREATE TEMPORARY TABLE countries_response (
  code STRING,
  name STRING,
  continent ROW<code STRING, name STRING>
) WITH (
  'connector' = 'rayflow-http-batch',
  'http.url' = 'https://countries.trevorblades.com/',
  'http.method' = 'POST',
  'http.request.headers' = '{"Content-Type":"application/json"}',
  'http.request.body' = '{"query":"query EuropeanCountries($continent: String!) { countries(filter: {continent: {eq: $continent}}) { code name continent { code name } } }","variables":{"continent":"EU"}}',
  'http.response.records.path' = '$.data.countries'
);

CREATE TABLE IF NOT EXISTS learning.http_template_post_europe_countries (
  country_code STRING,
  country_name STRING,
  continent_code STRING,
  continent_name STRING,
  PRIMARY KEY (country_code) NOT ENFORCED
) WITH ('bucket' = '1');

INSERT INTO learning.http_template_post_europe_countries
SELECT code, name, continent.code, continent.name FROM countries_response;
$sql$,
    20, 'ACTIVE'
)
ON CONFLICT (job_type, template_category, template_name) WHERE deleted = 0
DO NOTHING;
