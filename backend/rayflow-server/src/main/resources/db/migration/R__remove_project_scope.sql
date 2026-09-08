-- Retire the experimental project layer while preserving applied migration checksums.
-- Only project metadata is removed; jobs, workflows, versions and tenant ownership stay intact.
-- Also runs after a fresh installation or an upgrade from a pre-project release.
DO $$
DECLARE
    scoped_table TEXT;
BEGIN
    FOREACH scoped_table IN ARRAY ARRAY[
        'rf_job', 'rf_job_version', 'rf_job_execution', 'rf_flink_savepoint',
        'rf_scheduler_workflow', 'rf_scheduler_workflow_node', 'rf_scheduler_workflow_edge',
        'rf_scheduler_workflow_variable', 'rf_scheduler_workflow_version', 'rf_scheduler_execution',
        'rf_scheduler_node_execution', 'rf_scheduler_execution_log', 'rf_debezium_cdc_job',
        'rf_debezium_cdc_job_deployment', 'rf_starrocks_deployment_job', 'rf_starrocks_deployment_record',
        'rf_open_api_key'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_legacy_project_scope ON %I', scoped_table);
        EXECUTE format('ALTER TABLE %I DROP COLUMN IF EXISTS project_id', scoped_table);
    END LOOP;
END $$;

DROP FUNCTION IF EXISTS rf_assign_legacy_project_scope();
DROP TABLE IF EXISTS rf_project;
