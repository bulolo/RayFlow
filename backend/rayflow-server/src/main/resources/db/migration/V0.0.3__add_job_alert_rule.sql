-- ==============================================================================
-- Add alert_rule column to rf_flink_job table
-- ==============================================================================

ALTER TABLE rf_flink_job ADD COLUMN alert_rule VARCHAR(128) NOT NULL DEFAULT 'FAILED';
