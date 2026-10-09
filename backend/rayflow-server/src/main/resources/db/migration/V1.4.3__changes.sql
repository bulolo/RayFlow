ALTER TABLE rf_job
    RENAME COLUMN starrocks_execution_mode TO starrocks_statement_type;

UPDATE rf_job
   SET starrocks_statement_type = 'QUERY'
 WHERE job_type = 'STARROCKS_SQL'
   AND starrocks_statement_type = 'CHECK';

UPDATE rf_job_version
   SET snapshot_json = (
       snapshot_json::jsonb - 'starrocksExecutionMode'
       || jsonb_build_object(
           'starrocksStatementType',
           CASE snapshot_json::jsonb ->> 'starrocksExecutionMode'
               WHEN 'CHECK' THEN 'QUERY'
               ELSE snapshot_json::jsonb ->> 'starrocksExecutionMode'
           END
       )
   )::text
 WHERE snapshot_json::jsonb ? 'starrocksExecutionMode';

ALTER TABLE rf_scheduler_workflow_node
    DROP COLUMN IF EXISTS starrocks_connection_id,
    DROP COLUMN IF EXISTS sql,
    DROP COLUMN IF EXISTS execution_mode,
    DROP COLUMN IF EXISTS result_assertions,
    DROP COLUMN IF EXISTS assertion_logic;
