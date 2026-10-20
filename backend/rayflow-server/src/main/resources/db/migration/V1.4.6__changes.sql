ALTER TABLE rf_job ADD COLUMN IF NOT EXISTS udf_function_name VARCHAR(128);

-- Persist development job directories independently of jobs so empty directories
-- are shared by every member of the workspace.
CREATE TABLE IF NOT EXISTS rf_job_group (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL REFERENCES rf_tenant(id),
    group_path VARCHAR(128) NOT NULL,
    created_by BIGINT REFERENCES rf_user(id),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_rf_job_group_tenant_path UNIQUE (tenant_id, group_path)
);

CREATE INDEX IF NOT EXISTS idx_rf_job_group_tenant ON rf_job_group(tenant_id);

-- Seed the shared directory tree from existing job paths.
INSERT INTO rf_job_group (tenant_id, group_path)
SELECT DISTINCT j.tenant_id,
       array_to_string((string_to_array(trim(both '/' from j.job_group), '/'))[1:depth.level], '/')
FROM rf_job j
CROSS JOIN LATERAL generate_series(
    1,
    cardinality(string_to_array(trim(both '/' from j.job_group), '/'))
) AS depth(level)
WHERE j.tenant_id IS NOT NULL
  AND NULLIF(trim(both '/' from j.job_group), '') IS NOT NULL
ON CONFLICT (tenant_id, group_path) DO NOTHING;

DO $$
BEGIN
    IF to_regclass('rf_flink_job_template') IS NOT NULL
       AND to_regclass('rf_job_template') IS NULL THEN
        ALTER TABLE rf_flink_job_template RENAME TO rf_job_template;
    END IF;
    IF to_regclass('idx_flink_job_template_status') IS NOT NULL
       AND to_regclass('idx_job_template_status') IS NULL THEN
        ALTER INDEX idx_flink_job_template_status RENAME TO idx_job_template_status;
    END IF;
END $$;

ALTER TABLE rf_job_template ADD COLUMN IF NOT EXISTS main_class VARCHAR(256);
ALTER TABLE rf_job_template ADD COLUMN IF NOT EXISTS udf_function_name VARCHAR(128);
ALTER TABLE rf_job_template DROP CONSTRAINT IF EXISTS rf_flink_job_template_job_type_check;
ALTER TABLE rf_job_template
    ADD CONSTRAINT rf_job_template_job_type_check
        CHECK (job_type IN ('SQL', 'SHELL', 'STARROCKS_SQL', 'FLINK_UDF'));

-- Move old UDF drafts and published artifacts into the shared job/version tables.
-- The built-in Learning UDF gets one canonical job name to avoid a duplicate entry.
DO $$
BEGIN
    IF to_regclass('rf_flink_udf_resource') IS NOT NULL
       AND to_regclass('rf_flink_udf_draft') IS NOT NULL THEN
        EXECUTE $migration$
            WITH udf_names AS (
                SELECT tenant_id, udf_name FROM rf_flink_udf_resource WHERE deleted = 0
                UNION
                SELECT tenant_id, udf_name FROM rf_flink_udf_draft
            ), latest_resource AS (
                SELECT DISTINCT ON (tenant_id, udf_name)
                    tenant_id, udf_name, class_name, source_code, jar_resource_id,
                    created_at, system_built_in
                FROM rf_flink_udf_resource
                WHERE deleted = 0
                ORDER BY tenant_id, udf_name, created_at DESC, id DESC
            ), latest_draft AS (
                SELECT DISTINCT ON (tenant_id, udf_name)
                    tenant_id, udf_name, class_name, source_code, created_at
                FROM rf_flink_udf_draft
                ORDER BY tenant_id, udf_name, updated_at DESC, id DESC
            ), job_data AS (
                SELECT n.tenant_id,
                       CASE WHEN COALESCE(r.system_built_in, FALSE)
                            THEN 'learning-text-transform-udf'
                            ELSE replace(n.udf_name, '_', '-') END AS job_name,
                       n.udf_name,
                       COALESCE(d.class_name, r.class_name) AS class_name,
                       COALESCE(d.source_code, r.source_code) AS source_code,
                       r.jar_resource_id,
                       (d.udf_name IS NOT NULL) AS has_draft,
                       (r.udf_name IS NOT NULL) AS has_release,
                       COALESCE(d.created_at, r.created_at, CURRENT_TIMESTAMP) AS created_at
                FROM udf_names n
                LEFT JOIN latest_resource r USING (tenant_id, udf_name)
                LEFT JOIN latest_draft d USING (tenant_id, udf_name)
            )
            INSERT INTO rf_job (
                job_name, job_group, job_type, cluster_id, status, publish_status,
                content, main_class, udf_function_name, dependency_refs,
                description, job_tags, alert_rule, tenant_id, created_at, updated_at
            )
            SELECT d.job_name,
                   CASE WHEN d.job_name = 'learning-text-transform-udf'
                        THEN 'learning/flink-udf' ELSE 'flink-udf' END,
                   'FLINK_UDF',
                   (SELECT c.id FROM rf_flink_cluster c
                    WHERE c.deleted = 0 AND c.status = 'RUNNING'
                      AND (c.tenant_id = d.tenant_id OR c.cluster_scope = 'PLATFORM')
                    ORDER BY ((c.tenant_id = d.tenant_id) IS TRUE) DESC, c.id LIMIT 1),
                   'CREATED',
                   CASE WHEN d.has_release AND d.has_draft THEN 'OUTDATED'
                        WHEN d.has_release THEN 'PUBLISHED' ELSE 'UNPUBLISHED' END,
                   d.source_code, d.class_name, d.udf_name,
                   d.jar_resource_id::text,
                   NULL, 'udf', 'FAILED',
                   d.tenant_id, d.created_at, d.created_at
            FROM job_data d
            WHERE NOT EXISTS (
                SELECT 1 FROM rf_job j
                WHERE j.tenant_id = d.tenant_id AND j.job_name = d.job_name
                  AND j.job_type = 'FLINK_UDF' AND j.deleted = 0
            )
        $migration$;

        EXECUTE $migration$
            WITH ranked_resources AS (
                SELECT r.*,
                       row_number() OVER (
                           PARTITION BY r.tenant_id, r.udf_name
                           ORDER BY r.created_at, r.id
                       ) AS version_no,
                       CASE WHEN r.system_built_in
                            THEN 'learning-text-transform-udf'
                            ELSE replace(r.udf_name, '_', '-') END AS job_name
                FROM rf_flink_udf_resource r
                WHERE r.deleted = 0
            )
            INSERT INTO rf_job_version (
                job_id, version_no, version_name, snapshot_json, remark,
                tenant_id, created_by, created_at, updated_at
            )
            SELECT j.id, r.version_no, 'V' || r.version_no,
                   jsonb_build_object(
                       'id', j.id, 'jobName', j.job_name, 'jobGroup', j.job_group,
                       'jobType', 'FLINK_UDF', 'clusterId', j.cluster_id,
                       'status', 'CREATED', 'publishStatus', 'PUBLISHED',
                       'content', r.source_code, 'mainClass', r.class_name,
                       'udfFunctionName', r.udf_name,
                       'dependencyRefs', r.jar_resource_id::text,
                       'description', j.description, 'jobTags', j.job_tags,
                       'alertRule', 'FAILED', 'createdAt', r.created_at,
                       'updatedAt', r.updated_at
                   )::text,
                   '历史版本 ' || r.udf_version,
                   r.tenant_id, NULL, r.created_at, r.updated_at
            FROM ranked_resources r
            JOIN rf_job j ON j.tenant_id = r.tenant_id
                         AND j.job_name = r.job_name
                         AND j.job_type = 'FLINK_UDF'
                         AND j.deleted = 0
            WHERE NOT EXISTS (
                SELECT 1 FROM rf_job_version v
                WHERE v.job_id = j.id AND v.version_no = r.version_no
                  AND v.tenant_id = r.tenant_id AND v.deleted = 0
            )
        $migration$;

        IF to_regclass('rf_flink_udf_draft') IS NOT NULL THEN
            EXECUTE 'DROP TABLE rf_flink_udf_draft';
        END IF;
        IF to_regclass('rf_flink_udf_resource') IS NOT NULL THEN
            EXECUTE 'DROP TABLE rf_flink_udf_resource';
        END IF;
    ELSIF to_regclass('rf_flink_udf_resource') IS NOT NULL
       OR to_regclass('rf_flink_udf_draft') IS NOT NULL THEN
        RAISE EXCEPTION 'Legacy Flink UDF tables must exist as a pair before migration';
    END IF;
END $$;

INSERT INTO rf_job_template (
    job_type, template_name, template_category, description, job_tags, content,
    main_class, udf_function_name, sort_order, status
)
VALUES (
    'FLINK_UDF', 'Learning · 多种字符串处理', 'Learning',
    '单个 ScalarFunction 通过 operation 参数提供 UPPER、LOWER、TRIM 和 NORMALIZE 四种处理方式。',
    'learning,flink,udf,java',
    $java$package com.rayflow.learning.udf;

import org.apache.flink.table.functions.ScalarFunction;
import java.util.Locale;

public final class TextTransformFunction extends ScalarFunction {
    public String eval(String operation, String value) {
        if (value == null) return null;
        if (operation == null) throw new IllegalArgumentException("operation must not be null");
        return switch (operation.toUpperCase(Locale.ROOT)) {
            case "UPPER" -> value.toUpperCase(Locale.ROOT);
            case "LOWER" -> value.toLowerCase(Locale.ROOT);
            case "TRIM" -> value.trim();
            case "NORMALIZE" -> value.trim().toLowerCase(Locale.ROOT);
            default -> throw new IllegalArgumentException("Unsupported operation: " + operation);
        };
    }
}
$java$,
    'com.rayflow.learning.udf.TextTransformFunction', 'learning_text_transform', 10, 'ACTIVE'
)
ON CONFLICT (job_type, template_category, template_name) WHERE deleted = 0
DO UPDATE SET description = EXCLUDED.description, job_tags = EXCLUDED.job_tags,
              content = EXCLUDED.content, main_class = EXCLUDED.main_class,
              udf_function_name = EXCLUDED.udf_function_name,
              sort_order = EXCLUDED.sort_order, status = EXCLUDED.status,
              updated_at = CURRENT_TIMESTAMP;

UPDATE rf_job
SET description = '已绑定 Learning UDF JAR。先查看 SQL 中的函数注册语句，再运行示例；自定义 UDF 先发布并在 SQL 作业配置中添加 JAR 依赖，然后注册和调用函数。'
WHERE job_type = 'SQL' AND job_name = 'learning-flink-udf-preview' AND deleted = 0;

UPDATE rf_job
SET description = '已绑定 Learning UDF JAR；通过 SQL Gateway 注册并调用函数，将处理结果写入 Paimon 表 learning.udf_demo_results。'
WHERE job_type = 'SQL' AND job_name = 'learning-flink-udf-write' AND deleted = 0;

INSERT INTO rf_job_template (
    job_type, template_name, template_category, description, job_tags, content,
    main_class, udf_function_name, sort_order, status
)
VALUES
(
    'FLINK_UDF', '字符串清理', '字符串处理',
    '去除首尾空白，并将连续空白字符折叠为单个空格。',
    'flink,udf,string,clean',
    $java$package com.rayflow.udf;

import org.apache.flink.table.functions.ScalarFunction;

public final class StringCleanFunction extends ScalarFunction {
    public String eval(String value) {
        return value == null ? null : value.trim().replaceAll("\\s+", " ");
    }
}
$java$,
    'com.rayflow.udf.StringCleanFunction', 'clean_text', 20, 'ACTIVE'
),
(
    'FLINK_UDF', '邮箱地址脱敏', '数据脱敏',
    '保留邮箱域名，并隐藏用户名的大部分字符。',
    'flink,udf,string,masking,privacy',
    $java$package com.rayflow.udf;

import org.apache.flink.table.functions.ScalarFunction;

public final class EmailMaskFunction extends ScalarFunction {
    public String eval(String value) {
        if (value == null) return null;
        String email = value.trim();
        int at = email.lastIndexOf('@');
        if (at <= 0 || at == email.length() - 1) return email;
        String local = email.substring(0, at);
        String masked = local.length() <= 2
            ? "*".repeat(local.length())
            : local.substring(0, 1) + "*".repeat(local.length() - 2) + local.substring(local.length() - 1);
        return masked + email.substring(at);
    }
}
$java$,
    'com.rayflow.udf.EmailMaskFunction', 'mask_email', 30, 'ACTIVE'
)
ON CONFLICT (job_type, template_category, template_name) WHERE deleted = 0
DO UPDATE SET description = EXCLUDED.description, job_tags = EXCLUDED.job_tags,
              content = EXCLUDED.content, main_class = EXCLUDED.main_class,
              udf_function_name = EXCLUDED.udf_function_name,
              sort_order = EXCLUDED.sort_order, status = EXCLUDED.status,
              updated_at = CURRENT_TIMESTAMP;
