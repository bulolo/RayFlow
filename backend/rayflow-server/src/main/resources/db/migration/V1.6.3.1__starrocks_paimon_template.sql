INSERT INTO rf_job_template (
    template_name, template_category, job_type, description, job_tags, content, sort_order, status
)
VALUES (
    'Paimon Catalog 表预览',
    'StarRocks SQL 入门',
    'STARROCKS_SQL',
    '通过所选 StarRocks 连接读取已配置的 Paimon Catalog，最多返回 100 行。请替换 Catalog、数据库和表名。',
    'learning,starrocks,sql,query,paimon',
    $$-- 将 Catalog、数据库和表名替换为 StarRocks 连接中可访问的对象。
SELECT *
FROM `your_catalog`.`your_database`.`your_table`
LIMIT 100;$$,
    25,
    'ACTIVE'
)
ON CONFLICT (job_type, template_category, template_name) WHERE deleted = 0 DO NOTHING;
