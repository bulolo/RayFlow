ALTER TABLE rf_job_template DROP CONSTRAINT rf_job_template_job_type_check;

UPDATE rf_job_template SET job_type = 'DB_SQL' WHERE job_type = 'STARROCKS_SQL';

ALTER TABLE rf_job_template ADD CONSTRAINT rf_job_template_job_type_check
    CHECK (job_type IN ('SQL', 'SHELL', 'DB_SQL', 'FLINK_UDF'));

UPDATE rf_job SET job_type = 'DB_SQL' WHERE job_type = 'STARROCKS_SQL';
UPDATE rf_job SET execution_mode = 'db-sql' WHERE execution_mode = 'starrocks-sql';

UPDATE rf_scheduler_workflow_node SET node_type = 'DB_SQL' WHERE node_type = 'STARROCKS_SQL';
UPDATE rf_scheduler_workflow_node SET job_type = 'DB_SQL' WHERE job_type = 'STARROCKS_SQL';
