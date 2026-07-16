ALTER TABLE rf_platform_settings
    ADD COLUMN IF NOT EXISTS hide_open_source_info BOOLEAN NOT NULL DEFAULT FALSE;
