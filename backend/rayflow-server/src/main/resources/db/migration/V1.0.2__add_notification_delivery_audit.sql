ALTER TABLE rf_notification_record
    ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(32) NOT NULL DEFAULT 'SUCCESS',
    ADD COLUMN IF NOT EXISTS delivery_error TEXT;
