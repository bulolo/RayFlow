-- ==============================================================================
-- Add alert_channel_id to rf_flink_job table
-- ==============================================================================

ALTER TABLE rf_flink_job ADD COLUMN alert_channel_id BIGINT REFERENCES rf_notification_channel(id);

CREATE INDEX IF NOT EXISTS idx_flink_job_alert_channel ON rf_flink_job(alert_channel_id);
