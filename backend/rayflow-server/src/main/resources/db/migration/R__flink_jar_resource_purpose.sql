-- JAR 的加载位置不能表达其业务用途；用途是用户选择和平台审计所需的独立字段。
ALTER TABLE rf_flink_jar_resource
    ADD COLUMN IF NOT EXISTS purpose VARCHAR(256);

UPDATE rf_flink_jar_resource
SET purpose = '示例作业主包'
WHERE resource_name = 'flink-word-count'
  AND (purpose IS NULL OR purpose = '');

UPDATE rf_flink_jar_resource
SET purpose = 'Paimon Action 主 JAR'
WHERE resource_name LIKE 'paimon-flink-action-%'
  AND (purpose IS NULL OR purpose = '');
