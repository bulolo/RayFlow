CREATE TABLE IF NOT EXISTS rf_flink_dependency_component_config (
    profile_id VARCHAR(64) NOT NULL,
    component_id VARCHAR(128) NOT NULL,
    version VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (profile_id, component_id)
);

-- Editable dependency lines and Maven component catalogs; defaults remain available on upgrade.
CREATE TABLE IF NOT EXISTS rf_flink_dependency_profile (
    profile_id VARCHAR(64) PRIMARY KEY,
    definition_json TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
