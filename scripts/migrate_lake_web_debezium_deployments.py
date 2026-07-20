#!/usr/bin/env python3
"""Emit RayFlow setup SQL for lake-web Debezium CDC jobs.

The script reads lake-web MySQL connection settings from lake-web/backend/.env
and prints idempotent PostgreSQL SQL to stdout. It intentionally does not write
files or print database credentials.
"""

from __future__ import annotations

import base64
import json
import os
import subprocess
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ENV_FILE = ROOT.parent / "lake-web" / "backend" / ".env"
DEFAULT_LAKE_WEB_MYSQL_SETTINGS = {
    "MYSQL_HOST": "192.168.103.113",
    "MYSQL_PORT": "3306",
    "MYSQL_USER": "root",
    "MYSQL_PASSWORD": "@dakewe2022",
    "MYSQL_DB": "lake_web",
}
DEFAULT_CONNECTOR_CLASS = "io.debezium.connector.sqlserver.SqlServerConnector"
TARGET_ENV = os.environ.get("LAKE_WEB_TARGET_ENV", "TEST").strip().upper() or "TEST"
TARGET_TENANT_SLUG = os.environ.get("RAYFLOW_TARGET_TENANT_SLUG", "dev").strip() or "dev"
TARGET_CONNECTOR_NAME = os.environ.get("RAYFLOW_DEBEZIUM_CONNECTOR_NAME", "debezium connect").strip() or "debezium connect"


def read_env(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    values: dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def lake_web_mysql_settings() -> dict[str, str]:
    env_file = Path(os.environ.get("LAKE_WEB_ENV_FILE", str(DEFAULT_ENV_FILE)))
    file_settings = read_env(env_file)
    return {
        key: os.getenv(key) or file_settings.get(key) or DEFAULT_LAKE_WEB_MYSQL_SETTINGS[key]
        for key in DEFAULT_LAKE_WEB_MYSQL_SETTINGS
    }


def sql_literal(value: object) -> str:
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def normalize_deployment_status(value: str | None) -> str:
    mapping = {
        "deployed": "DEPLOYED",
        "running": "DEPLOYED",
        "failed": "FAILED",
        "stopped": "UNINSTALLED",
        "draft": "DRAFT",
    }
    return mapping.get((value or "DRAFT").lower(), "DRAFT")


def remote_state_for(status: str) -> str | None:
    if status == "DEPLOYED":
        return "RUNNING"
    if status == "FAILED":
        return "FAILED"
    if status == "UNINSTALLED":
        return "DESTROYED"
    return None


def connector_class_from(payload: dict[str, Any]) -> str:
    config = payload.get("config")
    if isinstance(config, dict):
        value = config.get("connector.class")
        if isinstance(value, str) and value.strip():
            return value.strip()
    return DEFAULT_CONNECTOR_CLASS


def config_from(payload: dict[str, Any], fallback_name: str, connector_class: str) -> dict[str, Any]:
    config = payload.get("config")
    if not isinstance(config, dict):
        config = {}
    config = dict(config)
    config["name"] = fallback_name
    config["connector.class"] = connector_class
    return config


def main() -> int:
    settings = lake_web_mysql_settings()

    query = r"""
SELECT
  name,
  COALESCE(group_name, ''),
  COALESCE(sort, 100),
  REPLACE(TO_BASE64(payload), '\n', ''),
  COALESCE(description, ''),
  COALESCE(status, 'draft'),
  COALESCE(DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s'), '')
FROM debezium_deployments
WHERE env = '{target_env}'
ORDER BY sort ASC, group_name IS NULL ASC, group_name ASC, name ASC
""".format(target_env=TARGET_ENV.replace("'", "''"))
    command = [
        os.environ.get("MYSQL_BIN", "mysql"),
        "--batch",
        "--raw",
        "--skip-column-names",
        "-h",
        settings["MYSQL_HOST"],
        "-P",
        settings["MYSQL_PORT"],
        "-u",
        settings["MYSQL_USER"],
        settings["MYSQL_DB"],
        "-e",
        query,
    ]
    mysql_env = os.environ.copy()
    mysql_env["MYSQL_PWD"] = settings["MYSQL_PASSWORD"]
    try:
        result = subprocess.run(command, env=mysql_env, check=True, text=True, capture_output=True)
    except FileNotFoundError:
        print("-- lake-web Debezium deployment migration skipped: mysql client not found")
        return 0
    except subprocess.CalledProcessError as exc:
        print("-- lake-web Debezium deployment migration failed")
        print("-- " + (exc.stderr or exc.stdout or "unknown mysql error").replace("\n", "\n-- "))
        return 1

    rows = [line.split("\t") for line in result.stdout.splitlines() if line.strip()]
    if not rows:
        print("-- lake-web Debezium deployment migration skipped: no deployment rows")
        return 0

    job_values: list[str] = []
    record_values: list[str] = []
    for row in rows:
        name, group_name, sort_order, payload_b64, description, raw_status, updated_at = (row + [""] * 7)[:7]
        payload = json.loads(base64.b64decode(payload_b64).decode("utf-8"))
        connector_class = connector_class_from(payload)
        config = config_from(payload, name, connector_class)
        config_json = json.dumps(config, ensure_ascii=False, separators=(",", ":"))
        status = normalize_deployment_status(raw_status)
        merged_description = description or group_name or None
        job_values.append(
            "("
            + ", ".join(
                [
                    sql_literal(name),
                    sql_literal(connector_class),
                    sql_literal(config_json),
                    "'ACTIVE'",
                    sql_literal(merged_description),
                ]
            )
            + ")"
        )
        record_values.append(
            "("
            + ", ".join(
                [
                    sql_literal(name),
                    sql_literal(status),
                    sql_literal(remote_state_for(status)),
                    "NULL",
                    "NULL" if status != "DEPLOYED" or not updated_at else sql_literal(updated_at),
                ]
            )
            + ")"
        )

    print("\\set ON_ERROR_STOP on")
    print(f"SELECT id AS target_tenant_id FROM rf_tenant WHERE tenant_slug = {sql_literal(TARGET_TENANT_SLUG)} AND deleted = 0 LIMIT 1")
    print("\\gset")
    print(f"SELECT COALESCE((SELECT id FROM rf_debezium_connector WHERE tenant_id = :target_tenant_id AND connector_name = {sql_literal(TARGET_CONNECTOR_NAME)} AND deleted = 0 LIMIT 1), 0) AS target_debezium_connector_id")
    print("\\gset")
    print("-- lake-web Debezium CDC job templates")
    print("WITH seed(job_name, connector_class, config, status, description) AS (")
    print("VALUES")
    print(",\n".join(job_values))
    print(")")
    print("""
INSERT INTO rf_debezium_cdc_job (
  job_name,
  connector_class,
  config,
  status,
  description,
  tenant_id
)
SELECT
  job_name,
  connector_class,
  config,
  status,
  description,
  :target_tenant_id
FROM seed
ON CONFLICT (tenant_id, job_name) WHERE deleted = 0 DO UPDATE
SET connector_class = EXCLUDED.connector_class,
    config = EXCLUDED.config,
    status = EXCLUDED.status,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;

WITH seed(job_name, deployment_status, remote_state, last_error, deployed_at) AS (
""")
    print("VALUES")
    print(",\n".join(record_values))
    print("""
)
INSERT INTO rf_debezium_cdc_job_deployment (
  job_id,
  connector_id,
  remote_name,
  deployment_status,
  remote_state,
  last_error,
  deployed_at,
  tenant_id
)
SELECT
  job.id,
  :target_debezium_connector_id,
  job.job_name,
  seed.deployment_status,
  seed.remote_state,
  seed.last_error,
  seed.deployed_at::timestamp,
  :target_tenant_id
FROM seed
JOIN rf_debezium_cdc_job job
  ON job.tenant_id = :target_tenant_id
 AND job.job_name = seed.job_name
 AND job.deleted = 0
WHERE :target_debezium_connector_id > 0
ON CONFLICT (tenant_id, job_id, connector_id) WHERE deleted = 0 DO UPDATE
SET remote_name = EXCLUDED.remote_name,
    deployment_status = EXCLUDED.deployment_status,
    remote_state = EXCLUDED.remote_state,
    last_error = EXCLUDED.last_error,
    deployed_at = EXCLUDED.deployed_at,
    updated_at = CURRENT_TIMESTAMP;
""")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
