UPDATE rf_flink_job_template
SET content = replace(content, chr(92) || 'n', chr(10)),
    updated_at = CURRENT_TIMESTAMP
WHERE job_type = 'STARROCKS_SQL'
  AND deleted = 0
  AND position(chr(92) || 'n' IN content) > 0;
