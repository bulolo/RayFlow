-- RayFlow 1.3.0 changes

-- Workspace defaults for SQL debug previews.
ALTER TABLE rf_tenant
    ADD COLUMN preview_parallelism INTEGER NOT NULL DEFAULT 1 CHECK (preview_parallelism BETWEEN 1 AND 1024),
    ADD COLUMN preview_timeout_seconds INTEGER NOT NULL DEFAULT 60 CHECK (preview_timeout_seconds BETWEEN 1 AND 1800);
