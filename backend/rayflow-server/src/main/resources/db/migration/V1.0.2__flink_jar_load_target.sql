ALTER TABLE rf_flink_jar_resource
    ADD COLUMN IF NOT EXISTS load_target VARCHAR(32) NOT NULL DEFAULT 'USER_LIB';

ALTER TABLE rf_flink_jar_resource
    ADD COLUMN IF NOT EXISTS plugin_directory VARCHAR(128);

UPDATE rf_flink_jar_resource
SET load_target = 'USER_LIB'
WHERE load_target IS NULL OR BTRIM(load_target) = '';

ALTER TABLE rf_flink_jar_resource
    DROP CONSTRAINT IF EXISTS ck_flink_jar_resource_load_target;

ALTER TABLE rf_flink_jar_resource
    ADD CONSTRAINT ck_flink_jar_resource_load_target
        CHECK (load_target IN ('USER_LIB', 'FLINK_LIB', 'PLUGIN'));
