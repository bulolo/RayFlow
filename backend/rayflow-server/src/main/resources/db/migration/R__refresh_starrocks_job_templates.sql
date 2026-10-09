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
        '维表主键空值巡检',
        'StarRocks 维表巡检',
        'STARROCKS_SQL',
        '统计维表主键为空的记录数。套用后配置结果断言 null_key_count = 0；将 your_catalog、your_database、your_table 和 your_key 替换为实际 Paimon Catalog 表名。',
        'learning,starrocks,sql,dimension,check,paimon',
        'SELECT COUNT(*) AS null_key_count\nFROM your_catalog.your_database.your_table\nWHERE your_key IS NULL;',
        30,
        'ACTIVE'
    ),
    (
        '维表重复主键巡检',
        'StarRocks 维表巡检',
        'STARROCKS_SQL',
        '列出维表中的重复主键及数量。套用后配置结果断言返回行数 = 0；将 your_catalog、your_database、your_table 和 your_key 替换为实际 Paimon Catalog 表名。',
        'learning,starrocks,sql,dimension,check,paimon',
        'SELECT your_key, COUNT(*) AS duplicate_count\nFROM your_catalog.your_database.your_table\nGROUP BY your_key\nHAVING COUNT(*) > 1\nORDER BY duplicate_count DESC\nLIMIT 100;',
        40,
        'ACTIVE'
    ),
    (
        '维表非空检查',
        'StarRocks 维表巡检',
        'STARROCKS_SQL',
        '统计维表记录数。套用后配置结果断言 row_count > 0；将 your_catalog、your_database 和 your_table 替换为实际 Paimon Catalog 表名。',
        'learning,starrocks,sql,dimension,check,paimon',
        'SELECT COUNT(*) AS row_count\nFROM your_catalog.your_database.your_table;',
        20,
        'ACTIVE'
    ),
    (
        '维表数据新鲜度检查',
        'StarRocks 维表巡检',
        'STARROCKS_SQL',
        '检查维表最新更新时间距当前时间的秒数。套用后配置结果断言 lag_seconds <= 3600；将 your_catalog、your_database、your_table 和 updated_at 替换为实际名称，按业务调整时限。',
        'learning,starrocks,sql,dimension,check,freshness,paimon',
        'SELECT UNIX_TIMESTAMP(CURRENT_TIMESTAMP()) - UNIX_TIMESTAMP(MAX(updated_at)) AS lag_seconds\nFROM your_catalog.your_database.your_table;',
        50,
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
