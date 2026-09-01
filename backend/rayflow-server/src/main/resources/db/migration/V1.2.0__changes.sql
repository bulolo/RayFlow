ALTER TABLE rf_tenant
    ADD COLUMN IF NOT EXISTS workflow_version_retention INT NOT NULL DEFAULT 5;
