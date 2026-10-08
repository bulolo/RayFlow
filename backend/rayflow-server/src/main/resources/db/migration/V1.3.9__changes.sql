ALTER TABLE rf_scheduler_workflow_node
    DROP COLUMN IF EXISTS node_name,
    DROP COLUMN IF EXISTS result_mode,
    ADD COLUMN IF NOT EXISTS starrocks_connection_id BIGINT NULL,
    ADD COLUMN IF NOT EXISTS sql TEXT NULL,
    ADD COLUMN IF NOT EXISTS execution_mode VARCHAR(16) NULL,
    ADD COLUMN IF NOT EXISTS result_assertions TEXT NULL,
    ADD COLUMN IF NOT EXISTS assertion_logic VARCHAR(8) NULL;

ALTER TABLE rf_job
    ADD COLUMN IF NOT EXISTS starrocks_connection_id BIGINT NULL,
    ADD COLUMN IF NOT EXISTS starrocks_execution_mode VARCHAR(16) NULL,
    ADD COLUMN IF NOT EXISTS starrocks_result_assertions TEXT NULL,
    ADD COLUMN IF NOT EXISTS starrocks_assertion_logic VARCHAR(8) NULL;

ALTER TABLE rf_flink_job_template
    DROP CONSTRAINT IF EXISTS rf_flink_job_template_job_type_check;

ALTER TABLE rf_flink_job_template
    ADD CONSTRAINT rf_flink_job_template_job_type_check
        CHECK (job_type IN ('SQL', 'SHELL', 'STARROCKS_SQL'));

ALTER TABLE rf_scheduler_workflow_node
    DROP CONSTRAINT IF EXISTS rf_scheduler_workflow_node_job_id_fkey,
    DROP CONSTRAINT IF EXISTS rf_scheduler_workflow_node_flink_job_id_fkey,
    ALTER COLUMN job_id DROP NOT NULL;

ALTER TABLE rf_scheduler_node_execution
    DROP CONSTRAINT IF EXISTS rf_scheduler_node_execution_job_id_fkey,
    DROP CONSTRAINT IF EXISTS rf_scheduler_node_execution_flink_job_id_fkey,
    ALTER COLUMN job_id DROP NOT NULL;

INSERT INTO rf_flink_job_template (
    template_name,
    template_category,
    job_type,
    description,
    job_tags,
    content,
    sort_order,
    status
)
VALUES
    (
        'StarRocks 连接检查',
        'StarRocks SQL 入门',
        'STARROCKS_SQL',
        '执行无表查询，确认当前 StarRocks 连接可用；创建作业后可在编辑器中修改并发布。',
        'learning,starrocks,sql,query',
        'SELECT CURRENT_TIMESTAMP() AS checked_at, 1 AS connection_ok;',
        10,
        'ACTIVE'
    ),
    (
        '数据库表清单',
        'StarRocks SQL 入门',
        'STARROCKS_SQL',
        '查询指定数据库中的表；将 your_database 替换为目标数据库名。',
        'learning,starrocks,sql,metadata',
        'SELECT table_name, table_type\nFROM information_schema.tables\nWHERE table_schema = ''your_database''\nORDER BY table_name\nLIMIT 100;',
        20,
        'ACTIVE'
    ),
    (
        '维表主键空值巡检',
        'StarRocks 维表巡检',
        'STARROCKS_SQL',
        '统计维表主键为空的记录数；将 your_database、your_table 和 your_key 替换为实际名称。',
        'learning,starrocks,sql,dimension,check',
        'SELECT COUNT(*) AS null_key_count\nFROM your_database.your_table\nWHERE your_key IS NULL;',
        30,
        'ACTIVE'
    ),
    (
        '维表重复主键巡检',
        'StarRocks 维表巡检',
        'STARROCKS_SQL',
        '列出维表中的重复主键及数量；将 your_database、your_table 和 your_key 替换为实际名称。',
        'learning,starrocks,sql,dimension,check',
        'SELECT your_key, COUNT(*) AS duplicate_count\nFROM your_database.your_table\nGROUP BY your_key\nHAVING COUNT(*) > 1\nORDER BY duplicate_count DESC\nLIMIT 100;',
        40,
        'ACTIVE'
    )
ON CONFLICT (job_type, template_category, template_name) WHERE deleted = 0
DO UPDATE SET
    description = EXCLUDED.description,
    job_tags = EXCLUDED.job_tags,
    content = EXCLUDED.content,
    sort_order = EXCLUDED.sort_order,
    status = EXCLUDED.status,
    updated_at = CURRENT_TIMESTAMP;
