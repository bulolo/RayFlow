#!/usr/bin/env python3
"""Emit RayFlow setup SQL for lake-web StarRocks deployment jobs.

The script reads lake-web MySQL connection settings from lake-web/backend/.env
and prints idempotent PostgreSQL SQL to stdout. It intentionally does not write
files or print database credentials.
"""

from __future__ import annotations

import base64
import os
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ENV_FILE = ROOT.parent / "lake-web" / "backend" / ".env"
DEFAULT_LAKE_WEB_MYSQL_SETTINGS = {
    "MYSQL_HOST": "192.168.103.113",
    "MYSQL_PORT": "3306",
    "MYSQL_USER": "root",
    "MYSQL_PASSWORD": "@dakewe2022",
    "MYSQL_DB": "lake_web",
}
TARGET_ENV = os.environ.get("LAKE_WEB_TARGET_ENV", "TEST").strip().upper() or "TEST"
TARGET_TENANT_SLUG = os.environ.get("RAYFLOW_TARGET_TENANT_SLUG", "dev").strip() or "dev"
TARGET_CONNECTION_NAME = os.environ.get("RAYFLOW_STARROCKS_CONNECTION_NAME", "starrocks").strip() or "starrocks"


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


def normalize_object_type(value: str | None) -> str:
    mapping = {
        "materialized_view": "MATERIALIZED_VIEW",
        "table": "TABLE",
        "view": "VIEW",
        "ddl": "DDL",
    }
    return mapping.get((value or "").lower(), (value or "MATERIALIZED_VIEW").upper())


def normalize_status(value: str | None) -> str:
    mapping = {
        "deployed": "DEPLOYED",
        "failed": "FAILED",
        "stopped": "UNINSTALLED",
        "draft": "DRAFT",
    }
    return mapping.get((value or "DRAFT").lower(), "DRAFT")


def main() -> int:
    settings = lake_web_mysql_settings()

    query = r"""
SELECT
  d.name,
  COALESCE(d.group_name, ''),
  COALESCE(d.sort, 100),
  d.object_type,
  COALESCE(d.database_name, 'scm'),
  REPLACE(TO_BASE64(d.sql_content), '\n', ''),
  COALESCE(d.description, ''),
  COALESCE(es.status, 'draft'),
  COALESCE(es.last_error, ''),
  COALESCE(DATE_FORMAT(es.last_deployed_at, '%Y-%m-%d %H:%i:%s'), '')
FROM starrocks_deployments d
LEFT JOIN starrocks_deployment_env_statuses es
  ON es.deployment_id = d.id AND es.env = '{target_env}'
ORDER BY d.sort ASC, d.id ASC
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
        print("-- lake-web StarRocks deployment migration skipped: mysql client not found")
        return 0
    except subprocess.CalledProcessError as exc:
        print("-- lake-web StarRocks deployment migration failed")
        print("-- " + (exc.stderr or exc.stdout or "unknown mysql error").replace("\n", "\n-- "))
        return 1

    rows = [line.split("\t") for line in result.stdout.splitlines() if line.strip()]
    if not rows:
        print("-- lake-web StarRocks deployment migration skipped: no deployment rows")
        return 0

    print("\\set ON_ERROR_STOP on")
    print(f"SELECT id AS target_tenant_id FROM rf_tenant WHERE tenant_slug = {sql_literal(TARGET_TENANT_SLUG)} AND deleted = 0 LIMIT 1")
    print("\\gset")
    print(f"SELECT COALESCE((SELECT id FROM rf_starrocks_connection WHERE tenant_id = :target_tenant_id AND connection_name = {sql_literal(TARGET_CONNECTION_NAME)} AND deleted = 0 LIMIT 1), 0) AS target_starrocks_connection_id")
    print("\\gset")
    print("-- lake-web StarRocks deployment jobs")
    print("WITH seed(job_name, group_name, sort_order, object_type, database_name, sql_content, description, deployment_status, last_error, deployed_at) AS (")
    values: list[str] = []
    for row in rows:
        name, group_name, sort_order, object_type, database_name, sql_b64, description, status, last_error, deployed_at = (row + [""] * 10)[:10]
        sql_content = base64.b64decode(sql_b64).decode("utf-8")
        values.append(
            "("
            + ", ".join(
                [
                    sql_literal(name),
                    sql_literal(group_name or None),
                    str(int(sort_order or 100)),
                    sql_literal(normalize_object_type(object_type)),
                    sql_literal(database_name or "scm"),
                    sql_literal(sql_content),
                    sql_literal(description or None),
                    sql_literal(normalize_status(status)),
                    sql_literal(last_error or None),
                    "NULL" if not deployed_at else sql_literal(deployed_at),
                ]
            )
            + ")"
        )
    print("VALUES")
    print(",\n".join(values))
    print(")")
    print("""
INSERT INTO rf_starrocks_deployment_job (
  job_name,
  group_name,
  sort_order,
  object_type,
  database_name,
  sql_content,
  status,
  description,
  tenant_id
)
SELECT
  job_name,
  group_name,
  sort_order,
  object_type,
  database_name,
  sql_content,
  'ACTIVE',
  description,
  :target_tenant_id
FROM seed
ON CONFLICT (tenant_id, job_name) WHERE deleted = 0 DO UPDATE
SET group_name = EXCLUDED.group_name,
    sort_order = EXCLUDED.sort_order,
    object_type = EXCLUDED.object_type,
    database_name = EXCLUDED.database_name,
    sql_content = EXCLUDED.sql_content,
    status = EXCLUDED.status,
    description = EXCLUDED.description,
    updated_at = CURRENT_TIMESTAMP;

WITH seed(job_name, deployment_status, last_error, deployed_at) AS (
""")
    record_values = []
    for row in rows:
        name, *_rest, status, last_error, deployed_at = (row + [""] * 10)[:10]
        record_values.append(
            "("
            + ", ".join(
                [
                    sql_literal(name),
                    sql_literal(normalize_status(status)),
                    sql_literal(last_error or None),
                    "NULL" if not deployed_at else sql_literal(deployed_at),
                ]
            )
            + ")"
        )
    print("VALUES")
    print(",\n".join(record_values))
    print("""
)
INSERT INTO rf_starrocks_deployment_record (
  job_id,
  connection_id,
  object_name,
  deployment_status,
  last_error,
  deployed_at,
  checked_at,
  tenant_id
)
SELECT
  job.id,
  :target_starrocks_connection_id,
  job.job_name,
  seed.deployment_status,
  seed.last_error,
  seed.deployed_at::timestamp,
  CURRENT_TIMESTAMP,
  :target_tenant_id
FROM seed
JOIN rf_starrocks_deployment_job job
  ON job.tenant_id = :target_tenant_id
 AND job.job_name = seed.job_name
 AND job.deleted = 0
WHERE :target_starrocks_connection_id > 0
ON CONFLICT (tenant_id, job_id, connection_id) WHERE deleted = 0 DO UPDATE
SET object_name = EXCLUDED.object_name,
    deployment_status = EXCLUDED.deployment_status,
    last_error = EXCLUDED.last_error,
    deployed_at = EXCLUDED.deployed_at,
    checked_at = EXCLUDED.checked_at,
    updated_at = CURRENT_TIMESTAMP;
""")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
