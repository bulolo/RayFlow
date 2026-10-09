-- Keep built-in StarRocks data-quality examples together by rule category.
UPDATE rf_flink_job_template
   SET template_category = 'StarRocks 数据质量校验',
       updated_at = CURRENT_TIMESTAMP
 WHERE job_type = 'STARROCKS_SQL'
   AND template_category = 'StarRocks 维表巡检'
   AND template_name IN (
       '维表非空检查',
       '维表主键空值巡检',
       '维表重复主键巡检',
       '维表数据新鲜度检查'
   )
   AND deleted = 0;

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
        '维表非空检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '统计维表记录数。配置结果列断言 row_count > 0；将 your_catalog、your_database 和 your_table 替换为实际 Paimon Catalog 表名。',
        'learning,starrocks,sql,dimension,check,completeness,paimon',
        $$-- 作业结果断言：列 row_count > 0（COLUMN，GT，期望值 0）。
SELECT COUNT(*) AS row_count
FROM your_catalog.your_database.your_table;$$,
        10,
        'ACTIVE'
    ),
    (
        '维表主键空值巡检',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '统计主键为 NULL 的记录数。配置结果列断言 null_key_count = 0；将表名和 your_key 替换为实际名称。',
        'learning,starrocks,sql,dimension,check,completeness,paimon',
        $$-- 作业结果断言：列 null_key_count = 0（COLUMN，EQ，期望值 0）。
SELECT COUNT(*) AS null_key_count
FROM your_catalog.your_database.your_table
WHERE your_key IS NULL;$$,
        20,
        'ACTIVE'
    ),
    (
        '维表空字符串检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '统计文本字段为空字符串或只包含空格的记录数。配置结果列断言 empty_value_count = 0；将表名和 your_text_column 替换为实际名称。',
        'learning,starrocks,sql,dimension,check,completeness,paimon',
        $$-- 作业结果断言：列 empty_value_count = 0（COLUMN，EQ，期望值 0）。
SELECT COUNT(*) AS empty_value_count
FROM your_catalog.your_database.your_table
WHERE your_text_column IS NOT NULL
  AND TRIM(your_text_column) = '';$$,
        30,
        'ACTIVE'
    ),
    (
        '维表重复主键巡检',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '列出出现多次的键值及其次数。配置返回行数断言 = 0；将表名和 your_key 替换为实际名称。',
        'learning,starrocks,sql,dimension,check,uniqueness,paimon',
        $$-- 作业结果断言：返回行数 = 0（ROW_COUNT，EQ，期望值 0）。
SELECT your_key, COUNT(*) AS duplicate_count
FROM your_catalog.your_database.your_table
GROUP BY your_key
HAVING COUNT(*) > 1
ORDER BY duplicate_count DESC
LIMIT 100;$$,
        40,
        'ACTIVE'
    ),
    (
        '编码格式正则检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '列出不符合正则格式的记录。配置返回行数断言 = 0；替换表名、your_code 和正则表达式。',
        'learning,starrocks,sql,accuracy,regex,check,paimon',
        $$-- 作业结果断言：返回行数 = 0（ROW_COUNT，EQ，期望值 0）。
SELECT your_code
FROM your_catalog.your_database.your_table
WHERE your_code IS NOT NULL
  AND NOT REGEXP(your_code, '^[A-Z0-9]{8}$')
LIMIT 100;$$,
        50,
        'ACTIVE'
    ),
    (
        '字段长度检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '列出长度不在允许范围内的记录。配置返回行数断言 = 0；替换表名、your_code 和长度上下限。',
        'learning,starrocks,sql,accuracy,length,check,paimon',
        $$-- 作业结果断言：返回行数 = 0（ROW_COUNT，EQ，期望值 0）。
SELECT your_code, LENGTH(your_code) AS actual_length
FROM your_catalog.your_database.your_table
WHERE your_code IS NOT NULL
  AND (LENGTH(your_code) < 8 OR LENGTH(your_code) > 12)
LIMIT 100;$$,
        60,
        'ACTIVE'
    ),
    (
        '数值区间检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '列出超出允许数值区间的记录。配置返回行数断言 = 0；替换表名、your_amount 和业务上下限。',
        'learning,starrocks,sql,accuracy,range,check,paimon',
        $$-- 作业结果断言：返回行数 = 0（ROW_COUNT，EQ，期望值 0）。
SELECT your_amount
FROM your_catalog.your_database.your_table
WHERE your_amount IS NOT NULL
  AND (your_amount < 0 OR your_amount > 100000)
LIMIT 100;$$,
        70,
        'ACTIVE'
    ),
    (
        '枚举值检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '列出不在允许枚举值中的记录；示例同时将 NULL 视为异常。配置返回行数断言 = 0，并替换表名、your_status 和允许值。',
        'learning,starrocks,sql,standard,enum,check,paimon',
        $$-- 作业结果断言：返回行数 = 0（ROW_COUNT，EQ，期望值 0）。
SELECT your_status
FROM your_catalog.your_database.your_table
WHERE your_status IS NULL
   OR your_status NOT IN ('ACTIVE', 'INACTIVE')
LIMIT 100;$$,
        80,
        'ACTIVE'
    ),
    (
        '关联记录存在性检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '列出主表中在参照表找不到关联键的记录。两张表都必须能从当前 StarRocks 连接访问；配置返回行数断言 = 0，并替换表名和键列。',
        'learning,starrocks,sql,relationship,check,paimon',
        $$-- 作业结果断言：返回行数 = 0（ROW_COUNT，EQ，期望值 0）。
SELECT source.your_key
FROM your_catalog.your_database.source_table AS source
WHERE source.your_key IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM your_catalog.your_database.reference_table AS reference
      WHERE reference.your_key = source.your_key
  )
LIMIT 100;$$,
        90,
        'ACTIVE'
    ),
    (
        '同连接行数一致性检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '比较当前表与参照表的行数。两张表都必须能从当前 StarRocks 连接访问；配置结果列断言 row_count_diff = 0，并替换两张表名。',
        'learning,starrocks,sql,consistency,check,paimon',
        $$-- 作业结果断言：列 row_count_diff = 0（COLUMN，EQ，期望值 0）。
SELECT ABS(source_stats.row_count - reference_stats.row_count) AS row_count_diff
FROM (
    SELECT COUNT(*) AS row_count
    FROM your_catalog.your_database.source_table
) AS source_stats
CROSS JOIN (
    SELECT COUNT(*) AS row_count
    FROM your_catalog.your_database.reference_table
) AS reference_stats;$$,
        100,
        'ACTIVE'
    ),
    (
        '维表数据新鲜度检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '检查维表最新更新时间距当前时间的秒数。配置结果列断言 lag_seconds <= 3600；将表名和 updated_at 替换为实际名称，并按业务调整时限。',
        'learning,starrocks,sql,dimension,check,freshness,paimon',
        $$-- 作业结果断言：列 lag_seconds <= 3600（COLUMN，LTE，期望值 3600）。
SELECT UNIX_TIMESTAMP(CURRENT_TIMESTAMP()) - UNIX_TIMESTAMP(MAX(updated_at)) AS lag_seconds
FROM your_catalog.your_database.your_table;$$,
        110,
        'ACTIVE'
    ),
    (
        '自定义 SQL 异常检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '编写自己的只读异常查询，并配置返回行数断言 = 0。' || chr(36) || '{schema}、' || chr(36) || '{table}、' || chr(36) || '{column} 需在工作空间变量或工作流变量中定义；变量会直接替换进 SQL。',
        'learning,starrocks,sql,custom,check',
        '-- 作业结果断言：返回行数 = 0（ROW_COUNT，EQ，期望值 0）。' || E'\nSELECT ' || chr(36) || '{column} AS abnormal_value' || E'\nFROM ' || chr(36) || '{schema}.' || chr(36) || '{table}' || E'\nWHERE ' || chr(36) || '{column} IS NULL\nLIMIT 100;',
        120,
        'ACTIVE'
    ),
    (
        '多维表批量空表检查',
        'StarRocks 数据质量校验',
        'STARROCKS_SQL',
        '用一个作业逐表检查多张维表是否为空。当前示例为 3 张表；按实际数量复制或删除 UNION ALL 分支并替换表名。查询只返回空表，每张空表占一行；断言返回行数 = 0 表示异常表清单为空，即每张维表都有数据。所有表须能通过同一 StarRocks 连接访问。',
        'learning,starrocks,sql,dimension,check,completeness,batch',
        $$
-- 此 SQL 只返回空表：每张空表占结果一行。断言“返回行数 = 0”表示异常表清单为空，即每张维表都有数据。
-- 按实际表数量复制或删除 UNION ALL 分支。
SELECT table_name, row_count
FROM (
    SELECT 'your_catalog.your_database.dim_table_01' AS table_name, COUNT(*) AS row_count
    FROM your_catalog.your_database.dim_table_01
    HAVING COUNT(*) = 0
    UNION ALL
    SELECT 'your_catalog.your_database.dim_table_02' AS table_name, COUNT(*) AS row_count
    FROM your_catalog.your_database.dim_table_02
    HAVING COUNT(*) = 0
    UNION ALL
    SELECT 'your_catalog.your_database.dim_table_03' AS table_name, COUNT(*) AS row_count
    FROM your_catalog.your_database.dim_table_03
    HAVING COUNT(*) = 0
) AS empty_dimensions
ORDER BY table_name;$$,
        130,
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
