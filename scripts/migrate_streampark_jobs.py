#!/usr/bin/env python3
"""
Migrate tagged StreamPark jobs into RayFlow development jobs.

The script intentionally uses local mysql/psql CLIs instead of adding Python DB
dependencies. It writes changes by default; set DRY_RUN=1 to preview only.
"""

from __future__ import annotations

import base64
import csv
import json
import os
import re
import shlex
import subprocess
import sys
import zlib
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any


ROOT_DIR = Path(__file__).resolve().parents[1]
REPORT_PATH = ROOT_DIR / "tmp" / "streampark-job-migration-report.json"
RUNTIME_MANIFEST_PATH = (
    ROOT_DIR / "backend" / "rayflow-server" / "src" / "main" / "resources"
    / "flink-runtime-manifest.properties"
)
DEFAULT_LAKE_WEB_ENV_FILE = ROOT_DIR.parent / "lake-web" / "backend" / ".env"
DEFAULT_LAKE_WEB_MYSQL_SETTINGS = {
    "MYSQL_HOST": "192.168.103.113",
    "MYSQL_PORT": "3306",
    "MYSQL_USER": "root",
    "MYSQL_PASSWORD": "@dakewe2022",
    "MYSQL_DB": "lake_web",
}


def load_runtime_manifest() -> dict[str, str]:
    values: dict[str, str] = {}
    for line in RUNTIME_MANIFEST_PATH.read_text(encoding="utf-8").splitlines():
        normalized = line.strip()
        if not normalized or normalized.startswith("#") or "=" not in normalized:
            continue
        key, value = normalized.split("=", 1)
        values[key.strip()] = value.strip()
    return values


RUNTIME_MANIFEST = load_runtime_manifest()

DEFAULT_STREAMPARK_HOST = "192.168.103.113"
DEFAULT_STREAMPARK_PORT = "3306"
DEFAULT_STREAMPARK_USER = "root"
DEFAULT_STREAMPARK_PASSWORD = "@dakewe2022"
DEFAULT_STREAMPARK_DATABASE = "streampark"
_lake_web_cluster_configs: dict[tuple[str, str], dict[str, str]] = {}
WAREHOUSE_LAYERS = ("cdc", "ods", "dim", "dwd", "dws", "dwm", "ads")
IGNORED_FLINK_CONFIG_KEYS = {
    "kubernetes.service-account",
}
K8S_STRUCTURED_RESOURCE_KEYS = {
    "kubernetes.jobmanager.cpu.amount",
    "kubernetes.taskmanager.cpu.amount",
    "jobmanager.memory.process.size",
    "taskmanager.memory.process.size",
    "taskmanager.numberOfTaskSlots",
    "parallelism.default",
}
PAIMON_CATALOG_VARIABLES = {"paimon-catalog", "paimon-prod-catalog"}
LEGACY_PAIMON_WAREHOUSE = "s3://lakedata/paimon"
RAYFLOW_PAIMON_WAREHOUSE = "s3://lakedata/rayflow-paimon"
PAIMON_ACTION_MAIN_CLASS = "org.apache.paimon.flink.action.FlinkActions"
PLATFORM_JAR_VERSIONS = {
    "paimon-flink": RUNTIME_MANIFEST["paimon.version"],
    "paimon-s3": RUNTIME_MANIFEST["paimon.version"],
    "paimon-flink-cdc": RUNTIME_MANIFEST["paimon.version"],
    "paimon-flink-action": RUNTIME_MANIFEST["paimon.version"],
    "flink-sql-connector-mysql-cdc": RUNTIME_MANIFEST["flink-cdc.version"],
    "flink-sql-connector-postgres-cdc": RUNTIME_MANIFEST["flink-cdc.version"],
    "flink-sql-connector-mongodb-cdc": RUNTIME_MANIFEST["flink-cdc.version"],
    "flink-sql-connector-sqlserver-cdc": RUNTIME_MANIFEST["flink-cdc.version"],
    "flink-sql-connector-kafka": RUNTIME_MANIFEST["flink-kafka.version"],
    "mysql-connector-java": RUNTIME_MANIFEST["mysql-driver.version"],
    "flink-shaded-hadoop-2-uber": RUNTIME_MANIFEST["flink-hadoop-shaded.version"],
}
PAIMON_CDC_CONNECTORS = {
    "mysql_sync_database": ("flink-sql-connector-mysql-cdc", True),
    "mysql_sync_table": ("flink-sql-connector-mysql-cdc", True),
    "mongodb_sync_database": ("flink-sql-connector-mongodb-cdc", False),
    "mongodb_sync_table": ("flink-sql-connector-mongodb-cdc", False),
    "postgres_sync_table": ("flink-sql-connector-postgres-cdc", False),
    "kafka_sync_database": ("flink-sql-connector-kafka", False),
    "kafka_sync_table": ("flink-sql-connector-kafka", False),
}
STREAMPARK_CREATOR_USERNAMES = {
    "yigo": "chen_yigao",
    "huangjiabin": "huang_jiabin",
    "黄佳彬": "huang_jiabin",
    "huangchuanyun": "huang_chuanyun",
    "黄传运": "huang_chuanyun",
}
SCHEDULER_WORKFLOWS = [
    {
        "workflow_name": "ads/jobs",
        "description": "从测试 DolphinScheduler 迁移的 StreamPark ADS 批任务串行编排。",
        "cron": "0 0 1 * * ? *",
        "period": "每日 01:00",
        "source_code": "167177419477152",
        "job_names": [
            "ads-scm-coa",
            "ads-wms-transferzt",
        ],
    },
    {
        "workflow_name": "bpm/dwd/jobs",
        "description": "从测试 DolphinScheduler 迁移的 StreamPark BPM DWD 批任务串行编排。",
        "cron": "0 1 0 * * ? *",
        "period": "每日 00:01",
        "source_code": "167177441480864",
        "job_names": [
            "dwd-bpm-dict-data",
            "dwd-bpm-sales-team-goal",
        ],
    },
    {
        "workflow_name": "crm/dwd/jobs",
        "description": "从测试 DolphinScheduler 迁移的 StreamPark CRM DWD 批任务编排。",
        "cron": "0 50 7-18 * * ? *",
        "period": "07:50-18:50 每小时",
        "source_code": "167177435996320",
        "job_names": [
            "dwm-crm-order-day-summary",
        ],
    },
    {
        "workflow_name": "crm/dwm/jobs",
        "description": "从测试 DolphinScheduler 迁移的 StreamPark CRM DWM 批任务串行编排。",
        "cron": "0 50 7-18 * * ? *",
        "period": "07:50-18:50 每小时",
        "source_code": "178426218719168",
        "job_names": [
            "dwm-crm-order-day-summary",
            "dwm-crm-order-fact",
            "dwm-crm-order-item-fact",
            "dwm-crm-sales-team-goal-plan",
        ],
    },
    {
        "workflow_name": "crm/dws/jobs",
        "description": "从测试 DolphinScheduler 迁移的 StreamPark CRM DWS 批任务串行编排。",
        "cron": "0 45 7-18 * * ? *",
        "period": "07:45-18:45 每小时",
        "source_code": "178426647863232",
        "job_names": [
            "dws-crm-team-sales-month-summary",
            "dws-crm-company-sales-month-summary",
        ],
    },
    {
        "workflow_name": "dam/dwd/jobs",
        "description": "从测试 DolphinScheduler 迁移的 StreamPark DAM DWD 批任务编排。",
        "cron": "0 0 1,12 * * ? *",
        "period": "每日 01:00 / 12:00",
        "source_code": "167177409891488",
        "job_names": [
            "dwd-dam-sap-outstock-receipt",
        ],
    },
    {
        "workflow_name": "dim/jobs",
        "description": "从测试 DolphinScheduler 迁移的 StreamPark DIM 批任务串行编排。",
        "cron": "0 6 0 * * ? *",
        "period": "每日 00:06",
        "source_code": "167164159382688",
        "job_names": [
            "dim-public-holiday",
            "dim-public-date",
            "dim-bpm-office",
            "dim-bpm-organization",
            "dim-bpm-org-date",
            "dim-bpm-companies",
            "dim-bpm-region",
            "dim-bpm-warehouse-location",
            "dim-bpm-areastore",
            "dim-bpm-manufacturers",
            "dim-bpm-customers",
            "dim-bpm-user",
            "dim-bpm-user-org",
            "dim-bpm-purchase-group",
            "dim-bpm-suppliers",
            "dim-bpm-team-date",
            "dim-bpm-sales-team",
            "dim-bpm-materials",
            "dim-wms-sku",
        ],
    },
    {
        "workflow_name": "sorting/dwd/jobs",
        "description": "从测试 DolphinScheduler 迁移的 StreamPark Sorting DWD 批任务编排。",
        "cron": "0 0 1,12 * * ? *",
        "period": "每日 01:00 / 12:00",
        "source_code": "172828126782400",
        "job_names": [
            "dwd-st-office-storage-record",
        ],
    },
    {
        "workflow_name": "wms/dwd/jobs",
        "description": "从测试 DolphinScheduler 迁移的 StreamPark WMS DWD 批任务串行编排。",
        "cron": "0 45 0 * * ? *",
        "period": "每日 00:45",
        "source_code": "167177369102496",
        "job_names": [
            "dwd-wms-sku-class",
            "dwd-wms-sku-stocksurplus-month",
        ],
    },
]
SCHEDULER_WORKFLOW_NAMES = {workflow["workflow_name"] for workflow in SCHEDULER_WORKFLOWS}


@dataclass
class SourceJob:
    source_id: int
    source_job_type: int | None
    job_name: str
    tags: str
    description: str | None
    source_creator: str
    parallelism: int | None
    streampark_version_id: int | None
    sql_id: int | None
    sql_version: int | None
    decoded_sql: str
    jar: str
    main_class: str
    args: str
    options: str
    hot_params: str
    dynamic_properties: str
    app_dependency: str
    sql_dependency: str


@dataclass
class SourceVariable:
    variable_name: str
    variable_value: str
    description: str


@dataclass
class TargetContext:
    tenant_id: int
    tenant_slug: str
    cluster_id: int
    jar_cluster_id: int
    cdc_cluster_id: int | None
    created_by: int
    creator_user_ids: dict[str, int]
    alert_channel_id: int


@dataclass
class SchedulerWorkflow:
    workflow_name: str
    description: str
    cron: str
    period: str
    source_code: str
    job_names: list[str]
    edges: list[tuple[str, str]]
    skipped: bool = False
    skip_reason: str = ""
    omitted_tasks: list[str] | None = None
    release_state: str = ""
    project_name: str = ""


@dataclass(frozen=True)
class PlatformJarResource:
    resource_id: int
    storage_uri: str


def env(name: str, default: str | None = None) -> str:
    value = os.getenv(name, default)
    if value is None or value == "":
        raise SystemExit(f"Missing required env: {name}")
    return value


def is_dry_run() -> bool:
    return os.getenv("DRY_RUN", "0").lower() not in {"0", "false", "no"}


def read_env_file(path: Path) -> dict[str, str]:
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
    env_file = Path(os.environ.get("LAKE_WEB_ENV_FILE", str(DEFAULT_LAKE_WEB_ENV_FILE)))
    file_settings = read_env_file(env_file)
    return {
        key: os.getenv(key) or file_settings.get(key) or DEFAULT_LAKE_WEB_MYSQL_SETTINGS[key]
        for key in DEFAULT_LAKE_WEB_MYSQL_SETTINGS
    }


def lake_web_cluster_config(source_env: str, config_type: str) -> dict[str, str]:
    cache_key = (source_env, config_type)
    if cache_key in _lake_web_cluster_configs:
        return _lake_web_cluster_configs[cache_key]
    settings = lake_web_mysql_settings()
    required = ["MYSQL_HOST", "MYSQL_PORT", "MYSQL_USER", "MYSQL_PASSWORD", "MYSQL_DB"]
    if not all(settings.get(key) for key in required):
        raise SystemExit(f"Missing lake-web MySQL settings for {config_type} source migration")
    query = (
        "SELECT config FROM cluster_configs "
        f"WHERE env = {sql_literal(source_env)} AND type = {sql_literal(config_type)} "
        "ORDER BY id DESC LIMIT 1"
    )
    command = [
        env("MYSQL_BIN", "mysql"),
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
    result = subprocess.run(command, text=True, capture_output=True, cwd=ROOT_DIR, env=mysql_env, check=False)
    if result.returncode != 0:
        raise SystemExit(f"Failed to read lake-web {config_type} source config")
    raw_config = result.stdout.strip()
    if not raw_config:
        raise SystemExit(f"lake-web {config_type} source config not found: {source_env}")
    data = json.loads(raw_config)
    config = {
        "host": str(data.get("host") or ""),
        "port": str(data.get("port") or ""),
        "user": str(data.get("username") or data.get("user") or ""),
        "password": str(data.get("password") or ""),
        "database": str(data.get("database") or ""),
    }
    _lake_web_cluster_configs[cache_key] = config
    return config


def streampark_source_config() -> dict[str, str]:
    source_env = os.getenv("STREAMPARK_SOURCE_ENV", "").strip().upper()
    if not source_env:
        return {}
    return lake_web_cluster_config(source_env, "streampark")


def streampark_setting(env_name: str, config_key: str, default: str) -> str:
    explicit = os.getenv(env_name)
    if explicit:
        return explicit
    config = streampark_source_config()
    return config.get(config_key) or default


def mysql_query(sql: str) -> list[dict[str, str]]:
    command = [
        env("MYSQL_BIN", "mysql"),
        "-h",
        streampark_setting("STREAMPARK_HOST", "host", DEFAULT_STREAMPARK_HOST),
        "-P",
        streampark_setting("STREAMPARK_PORT", "port", DEFAULT_STREAMPARK_PORT),
        "-u",
        streampark_setting("STREAMPARK_USER", "user", DEFAULT_STREAMPARK_USER),
        "--batch",
        "--raw",
        "--default-character-set=utf8mb4",
        streampark_setting("STREAMPARK_DATABASE", "database", DEFAULT_STREAMPARK_DATABASE),
        "-e",
        sql,
    ]
    mysql_env = os.environ.copy()
    mysql_env["MYSQL_PWD"] = streampark_setting("STREAMPARK_PASSWORD", "password", DEFAULT_STREAMPARK_PASSWORD)
    result = subprocess.run(
        command,
        text=True,
        capture_output=True,
        cwd=ROOT_DIR,
        env=mysql_env,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(f"MySQL query failed:\n{result.stderr}\nSQL:\n{sql}")
    rows = list(csv.DictReader(result.stdout.splitlines(), delimiter="\t"))
    return rows


def dolphinscheduler_source_config() -> dict[str, str]:
    source_env = (
        os.getenv("DOLPHINSCHEDULER_SOURCE_ENV")
        or os.getenv("STREAMPARK_SOURCE_ENV")
        or ""
    ).strip().upper()
    if not source_env:
        raise SystemExit("Missing DOLPHINSCHEDULER_SOURCE_ENV or STREAMPARK_SOURCE_ENV")
    return lake_web_cluster_config(source_env, "dolphinscheduler")


def dolphinscheduler_query(sql: str) -> list[dict[str, str]]:
    config = dolphinscheduler_source_config()
    command = external_psql_command(config, sql)
    pg_env = os.environ.copy()
    pg_env["PGPASSWORD"] = config["password"]
    result = subprocess.run(command, text=True, capture_output=True, cwd=ROOT_DIR, env=pg_env, check=False)
    if result.returncode != 0:
        raise RuntimeError(f"DolphinScheduler query failed:\n{result.stderr}\nSQL:\n{sql}")
    return list(csv.DictReader(result.stdout.splitlines()))


def external_psql_command(config: dict[str, str], sql: str) -> list[str]:
    explicit_psql_bin = os.getenv("PSQL_BIN", "").strip()
    if explicit_psql_bin:
        return [
            explicit_psql_bin,
            "-h",
            config["host"],
            "-p",
            config["port"] or "5432",
            "-U",
            config["user"],
            "-d",
            config["database"],
            "-X",
            "-q",
            "--csv",
            "-c",
            sql,
        ]

    compose_file = os.getenv("RAYFLOW_PG_COMPOSE_FILE", "").strip()
    compose_env_file = os.getenv("RAYFLOW_PG_COMPOSE_ENV_FILE", "").strip()
    if compose_file:
        command = ["docker", "compose"]
        if compose_env_file:
            command.extend(["--env-file", compose_env_file])
        command.extend([
            "-f",
            compose_file,
            "exec",
            "-T",
            "-e",
            "PGPASSWORD",
            "postgres",
            "psql",
            "-h",
            config["host"],
            "-p",
            config["port"] or "5432",
            "-U",
            config["user"],
            "-d",
            config["database"],
            "-X",
            "-q",
            "--csv",
            "-c",
            sql,
        ])
        return command

    return [
        "psql",
        "-h",
        config["host"],
        "-p",
        config["port"] or "5432",
        "-U",
        config["user"],
        "-d",
        config["database"],
        "-X",
        "-q",
        "--csv",
        "-c",
        sql,
    ]


def psql_command() -> list[str]:
    compose_file = os.getenv("RAYFLOW_PG_COMPOSE_FILE", "").strip()
    compose_env_file = os.getenv("RAYFLOW_PG_COMPOSE_ENV_FILE", "").strip()
    if compose_file:
        command = ["docker", "compose"]
        if compose_env_file:
            command.extend(["--env-file", compose_env_file])
        command.extend([
            "-f",
            compose_file,
            "exec",
            "-T",
            "postgres",
            "sh",
            "-c",
            'psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"',
            "psql",
        ])
        return command

    container = os.getenv("RAYFLOW_PG_CONTAINER", "").strip()
    if container:
        return [
            "docker",
            "exec",
            "-i",
            container,
            "psql",
            "-X",
            "-q",
            "-v",
            "ON_ERROR_STOP=1",
            "-U",
            env("RAYFLOW_DB_USER", "rayflow"),
            "-d",
            env("RAYFLOW_DB_NAME", "rayflow"),
        ]
    return [
        env("PSQL_BIN", "psql"),
        "-X",
        "-q",
        "-v",
        "ON_ERROR_STOP=1",
        "-h",
        env("RAYFLOW_DB_HOST", "localhost"),
        "-p",
        env("RAYFLOW_DB_PORT", "5433"),
        "-U",
        env("RAYFLOW_DB_USER", "rayflow"),
        "-d",
        env("RAYFLOW_DB_NAME", "rayflow"),
    ]


def psql_query(sql: str) -> list[dict[str, str]]:
    command = psql_command() + ["--csv", "-c", sql]
    pg_env = os.environ.copy()
    pg_env["PGPASSWORD"] = os.getenv("RAYFLOW_DB_PASSWORD", "rayflow123")
    result = subprocess.run(
        command,
        text=True,
        capture_output=True,
        cwd=ROOT_DIR,
        env=pg_env,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(f"Postgres query failed:\n{result.stderr}\nSQL:\n{sql}")
    return list(csv.DictReader(result.stdout.splitlines()))


def psql_execute(sql: str) -> None:
    command = psql_command()
    pg_env = os.environ.copy()
    pg_env["PGPASSWORD"] = os.getenv("RAYFLOW_DB_PASSWORD", "rayflow123")
    result = subprocess.run(
        command,
        input=sql,
        text=True,
        capture_output=True,
        cwd=ROOT_DIR,
        env=pg_env,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(f"Postgres execute failed:\n{result.stderr}\nSQL:\n{sql[:4000]}")


def sql_literal(value: Any) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, int):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def decode_streampark_sql(encoded: str) -> str:
    raw = base64.b64decode(encoded)
    return zlib.decompress(raw).decode("utf-8")


def decode_base64_text(encoded: str | None) -> str:
    if not encoded or encoded == "NULL":
        return ""
    return base64.b64decode(encoded).decode("utf-8")


def mysql_nullable(value: str | None) -> str | None:
    if value is None or value == "NULL":
        return None
    return value


def normalize_migrated_variable_value(variable_name: str, variable_value: str) -> str:
    if variable_name not in PAIMON_CATALOG_VARIABLES:
        return variable_value
    return variable_value.replace(LEGACY_PAIMON_WAREHOUSE, RAYFLOW_PAIMON_WAREHOUSE)


def normalize_job_name(job_name: str | None) -> str:
    return (job_name or "").strip().replace("_", "-")


def normalize_migrated_sql(job_name: str, sql: str) -> str:
    if normalize_job_name(job_name) != "dim-bpm-sales-team":
        return sql
    return normalize_dim_bpm_sales_team_sql(sql)


def normalize_dim_bpm_sales_team_sql(sql: str) -> str:
    normalized = sql
    normalized = normalized.replace(
        """    -- 采用标量子查询获取父团队名称，如有问题可改为 LEFT JOIN
    (SELECT name FROM paimon.`user`.ods_sales_team WHERE id = ost.pid) AS parent_team_name,""",
        "    parent_st.name AS parent_team_name,",
    )
    normalized = normalized.replace(
        """    COALESCE(
      (
        SELECT CAST(COUNT(*) AS INT)
        FROM paimon.`default`.dim_bpm_user AS u
        JOIN paimon.`user`.ods_sales_team   AS s2
          ON u.sales_team_id = s2.id
          AND u.status = TRUE
        WHERE
          s2.id = ost.id                                     -- 根团队自身
          OR LOCATE(
               CONCAT(',', CAST(ost.id AS STRING), ','),    -- 转为字符串并加逗号
               CONCAT(',', s2.pids, ',')                    -- 同上
             ) > 0                                         -- 下级团队匹配 
      ),
      0
    ) AS team_member_total,""",
        "    COALESCE(team_member_counts.team_member_total, 0) AS team_member_total,",
    )
    normalized = normalized.replace(
        """FROM paimon.`user`.ods_sales_team AS ost
LEFT JOIN paimon.`user`.ods_sales_team AS st1 """,
        """FROM paimon.`user`.ods_sales_team AS ost
LEFT JOIN paimon.`user`.ods_sales_team AS parent_st
       ON parent_st.id = ost.pid
LEFT JOIN paimon.`user`.ods_sales_team AS st1 """,
    )
    normalized = normalized.replace(
        """LEFT JOIN (SELECT 
    sales_team_id,""",
        """LEFT JOIN (
    SELECT
        root.id AS team_id,
        CAST(COUNT(*) AS INT) AS team_member_total
    FROM paimon.`user`.ods_sales_team AS root
    JOIN paimon.`user`.ods_sales_team AS s2
      ON s2.id = root.id
      OR LOCATE(CONCAT(',', CAST(root.id AS STRING), ','), CONCAT(',', s2.pids, ',')) > 0
    JOIN paimon.`default`.dim_bpm_user AS u
      ON u.sales_team_id = s2.id
     AND u.status = TRUE
    GROUP BY root.id
) AS team_member_counts
    ON team_member_counts.team_id = ost.id
LEFT JOIN (SELECT 
    sales_team_id,""",
    )
    return normalized


def read_source_jobs(tag: str) -> list[SourceJob]:
    # target_type=2 is StreamPark SQL content. Match StreamPark's own build rule:
    # migrate the newest candidate SQL first, then fall back to the effective SQL.
    # Real JAR/Paimon Action jobs have source job_type != 2 and no SQL row.
    sql = f"""
SELECT
  a.id AS source_id,
  a.job_type AS source_job_type,
  a.job_name,
  a.tags,
  a.description,
  COALESCE(NULLIF(TRIM(u.username), ''), NULLIF(TRIM(u.nick_name), '')) AS source_creator,
  COALESCE(NULLIF(a.total_task, 0), NULLIF(a.total_slot, 0), 1) AS parallelism,
  a.version_id AS streampark_version_id,
  a.jar,
  a.main_class,
  s.id AS sql_id,
  s.version AS sql_version,
  s.sql AS encoded_sql,
  REPLACE(TO_BASE64(COALESCE(a.args, '')), '\\n', '') AS args_base64,
  REPLACE(TO_BASE64(COALESCE(a.options, '')), '\\n', '') AS options_base64,
  REPLACE(TO_BASE64(COALESCE(a.hot_params, '')), '\\n', '') AS hot_params_base64,
  REPLACE(TO_BASE64(COALESCE(a.dynamic_properties, '')), '\\n', '') AS dynamic_properties_base64,
  REPLACE(TO_BASE64(COALESCE(a.dependency, '')), '\\n', '') AS app_dependency_base64,
  REPLACE(TO_BASE64(COALESCE(s.dependency, '')), '\\n', '') AS sql_dependency_base64
FROM t_flink_app a
LEFT JOIN t_user u ON u.user_id = a.user_id
LEFT JOIN t_flink_effective e
  ON e.id = (
    SELECT e2.id
    FROM t_flink_effective e2
    WHERE e2.app_id = a.id AND e2.target_type = 2
    ORDER BY e2.create_time DESC, e2.id DESC
    LIMIT 1
  )
LEFT JOIN t_flink_sql s
  ON s.id = COALESCE(
    (
      SELECT s2.id
      FROM t_flink_sql s2
      WHERE s2.app_id = a.id
        AND s2.candidate = 1
        AND NULLIF(TRIM(s2.sql), '') IS NOT NULL
      ORDER BY s2.version DESC, s2.create_time DESC, s2.id DESC
      LIMIT 1
    ),
    e.target_id
  )
WHERE FIND_IN_SET({sql_literal(tag)}, a.tags) > 0
ORDER BY a.id
"""
    rows = mysql_query(sql)
    jobs: list[SourceJob] = []
    for row in rows:
        encoded_sql = mysql_nullable(row.get("encoded_sql"))
        source_job_type = int(row["source_job_type"]) if mysql_nullable(row.get("source_job_type")) else None
        if source_job_type == 2 and not encoded_sql:
            raise RuntimeError(
                f"StreamPark Flink SQL job has neither candidate nor effective SQL: "
                f"app_id={row['source_id']} job_name={row['job_name']}"
            )
        decoded = ""
        if encoded_sql:
            try:
                decoded = decode_streampark_sql(encoded_sql)
            except Exception as exc:
                raise RuntimeError(f"Failed to decode StreamPark SQL for app_id={row['source_id']}: {exc}") from exc
        decoded = normalize_migrated_sql(row["job_name"], decoded)
        jobs.append(
            SourceJob(
                source_id=int(row["source_id"]),
                source_job_type=source_job_type,
                job_name=row["job_name"],
                tags=mysql_nullable(row.get("tags")) or "",
                description=mysql_nullable(row.get("description")),
                source_creator=mysql_nullable(row.get("source_creator")) or "",
                parallelism=int(row["parallelism"]) if mysql_nullable(row.get("parallelism")) else None,
                streampark_version_id=int(row["streampark_version_id"])
                if mysql_nullable(row.get("streampark_version_id"))
                else None,
                sql_id=int(row["sql_id"]) if mysql_nullable(row.get("sql_id")) else None,
                sql_version=int(row["sql_version"]) if mysql_nullable(row.get("sql_version")) else None,
                decoded_sql=decoded,
                jar=mysql_nullable(row.get("jar")) or "",
                main_class=mysql_nullable(row.get("main_class")) or "",
                args=decode_base64_text(row.get("args_base64")).strip(),
                options=decode_base64_text(row.get("options_base64")).strip(),
                hot_params=decode_base64_text(row.get("hot_params_base64")).strip(),
                dynamic_properties=decode_base64_text(row.get("dynamic_properties_base64")).strip(),
                app_dependency=decode_base64_text(row.get("app_dependency_base64")).strip(),
                sql_dependency=decode_base64_text(row.get("sql_dependency_base64")).strip(),
            )
        )
    return jobs


def read_source_variables(variable_names: list[str]) -> list[SourceVariable]:
    if not variable_names:
        return []
    values = ",".join(sql_literal(name) for name in variable_names)
    rows = mysql_query(
        "SELECT variable_code, REPLACE(TO_BASE64(variable_value), '\\n', '') AS variable_value_base64, "
        "REPLACE(TO_BASE64(COALESCE(description, '')), '\\n', '') AS description_base64 "
        f"FROM t_variable WHERE variable_code IN ({values}) "
        "ORDER BY modify_time DESC, id DESC"
    )
    variables: list[SourceVariable] = []
    seen: set[str] = set()
    for row in rows:
        variable_name = mysql_nullable(row.get("variable_code"))
        if not variable_name or variable_name in seen:
            continue
        value_base64 = mysql_nullable(row.get("variable_value_base64"))
        description_base64 = mysql_nullable(row.get("description_base64"))
        if value_base64 is None:
            continue
        variable_value = base64.b64decode(value_base64).decode("utf-8")
        description = base64.b64decode(description_base64 or "").decode("utf-8")
        variables.append(
            SourceVariable(
                variable_name=variable_name,
                variable_value=normalize_migrated_variable_value(variable_name, variable_value),
                description=description.strip(),
            )
        )
        seen.add(variable_name)
    return variables


def extract_variable_names(jobs: list[SourceJob]) -> list[str]:
    names: set[str] = set()
    for job in jobs:
        variable_sources = "\n".join([
            job.decoded_sql,
            job.args,
            job.options,
            job.hot_params,
            job.dynamic_properties,
        ])
        names.update(match.strip() for match in re.findall(r"\$\{([^}]+)}", variable_sources) if match.strip())
    extra_names = [
        name.strip()
        for name in os.getenv("SOURCE_VARIABLE_NAMES", "").split(",")
        if name.strip()
    ]
    names.update(extra_names)
    return sorted(names)


def resolve_target_context(jobs: list[SourceJob]) -> TargetContext:
    tenant_slug = env("TARGET_TENANT_SLUG", "dev")
    tenant_rows = psql_query(
        "SELECT id FROM rf_tenant "
        f"WHERE deleted = 0 AND tenant_slug = {sql_literal(tenant_slug)} LIMIT 1"
    )
    if not tenant_rows:
        raise SystemExit(f"Target tenant not found: {tenant_slug}")
    tenant_id = int(tenant_rows[0]["id"])

    source_tag = env("SOURCE_TAG", "batch")
    default_cluster = "standalone" if source_tag == "batch" else "k8s"
    cluster_id = resolve_cluster_id(tenant_id, "TARGET_CLUSTER_ID", "TARGET_CLUSTER_NAME", default_cluster)
    jar_cluster_id = resolve_cluster_id(tenant_id, "TARGET_JAR_CLUSTER_ID", "TARGET_JAR_CLUSTER_NAME", default_cluster)
    cdc_cluster_id = (
        resolve_cluster_id(tenant_id, "TARGET_CDC_CLUSTER_ID", "TARGET_CDC_CLUSTER_NAME", "k8s-cdc")
        if any(is_cdc_runtime_job(job) for job in jobs)
        else None
    )

    target_user_id = os.getenv("TARGET_USER_ID")
    if target_user_id:
        created_by = int(target_user_id)
    else:
        default_creator_username = env("TARGET_DEFAULT_CREATOR_USERNAME", "admin@rayflow.cn")
        user_rows = psql_query(
            "SELECT tu.user_id AS id FROM rf_tenant_user tu "
            "JOIN rf_user u ON u.id = tu.user_id AND u.deleted = 0 "
            f"WHERE tu.deleted = 0 AND tu.tenant_id = {tenant_id} "
            f"AND u.status = 1 AND u.username = {sql_literal(default_creator_username)} "
            "ORDER BY tu.user_id LIMIT 1"
        )
        if not user_rows:
            raise SystemExit(
                f"Default migration creator is not an active member of {tenant_slug}: {default_creator_username}"
            )
        created_by = int(user_rows[0]["id"])

    mapped_usernames = sorted(set(STREAMPARK_CREATOR_USERNAMES.values()))
    mapped_username_values = ",".join(sql_literal(username) for username in mapped_usernames)
    mapped_user_rows = psql_query(
        "SELECT u.username, u.id FROM rf_user u "
        "JOIN rf_tenant_user tu ON tu.user_id = u.id "
        f"WHERE u.deleted = 0 AND u.status = 1 AND tu.deleted = 0 AND tu.tenant_id = {tenant_id} "
        f"AND u.username IN ({mapped_username_values})"
    )
    creator_user_ids = {row["username"]: int(row["id"]) for row in mapped_user_rows}

    alert_channel_name = env("TARGET_ALERT_CHANNEL_NAME", "企业微信测试")
    alert_channel_rows = psql_query(
        "SELECT id FROM rf_notification_channel "
        f"WHERE deleted = 0 AND enabled = 1 AND tenant_id = {tenant_id} "
        f"AND name = {sql_literal(alert_channel_name)} "
        "ORDER BY id LIMIT 1"
    )
    if not alert_channel_rows:
        raise SystemExit(
            f"Target alert channel not found or disabled: {alert_channel_name}. "
            "Run setup first or set TARGET_ALERT_CHANNEL_NAME."
        )

    return TargetContext(
        tenant_id=tenant_id,
        tenant_slug=tenant_slug,
        cluster_id=cluster_id,
        jar_cluster_id=jar_cluster_id,
        cdc_cluster_id=cdc_cluster_id,
        created_by=created_by,
        creator_user_ids=creator_user_ids,
        alert_channel_id=int(alert_channel_rows[0]["id"]),
    )


def resolve_job_created_by(job: SourceJob, context: TargetContext) -> int:
    if os.getenv("TARGET_USER_ID"):
        return context.created_by
    target_username = STREAMPARK_CREATOR_USERNAMES.get(job.source_creator.strip().lower())
    return context.creator_user_ids.get(target_username, context.created_by)


def resolve_cluster_id(tenant_id: int, id_env: str, name_env: str, default_name: str) -> int:
    cluster_id_raw = os.getenv(id_env)
    if cluster_id_raw:
        cluster_id = int(cluster_id_raw)
        cluster_rows = psql_query(
            "SELECT id FROM rf_flink_cluster "
            f"WHERE deleted = 0 AND id = {cluster_id} "
            f"AND (tenant_id = {tenant_id} OR cluster_scope = 'PLATFORM') LIMIT 1"
        )
    else:
        cluster_name = env(name_env, default_name)
        cluster_rows = psql_query(
            "SELECT id FROM rf_flink_cluster "
            f"WHERE deleted = 0 AND cluster_name = {sql_literal(cluster_name)} "
            f"AND (tenant_id = {tenant_id} OR cluster_scope = 'PLATFORM') "
            "ORDER BY id LIMIT 1"
        )
    if not cluster_rows:
        raise SystemExit(f"Target Flink runtime not found. Set {id_env} or {name_env} explicitly.")
    return int(cluster_rows[0]["id"])


def existing_jobs(context: TargetContext, names: list[str]) -> dict[str, int]:
    if not names:
        return {}
    values = ",".join(sql_literal(name) for name in names)
    rows = psql_query(
        "SELECT job_name, id FROM rf_flink_job "
        f"WHERE deleted = 0 AND tenant_id = {context.tenant_id} AND job_name IN ({values})"
    )
    return {row["job_name"]: int(row["id"]) for row in rows}


def existing_job_dependency_refs(context: TargetContext, names: list[str]) -> dict[str, str]:
    if not names:
        return {}
    values = ",".join(sql_literal(name) for name in names)
    rows = psql_query(
        "SELECT job_name, COALESCE(dependency_refs, '') AS dependency_refs FROM rf_flink_job "
        f"WHERE deleted = 0 AND tenant_id = {context.tenant_id} AND job_name IN ({values})"
    )
    return {row["job_name"]: row["dependency_refs"] for row in rows}


def existing_variables(context: TargetContext, names: list[str]) -> dict[str, int]:
    if not names:
        return {}
    values = ",".join(sql_literal(name) for name in names)
    rows = psql_query(
        "SELECT variable_name, id FROM rf_variable "
        f"WHERE deleted = 0 AND tenant_id = {context.tenant_id} AND variable_name IN ({values})"
    )
    return {row["variable_name"]: int(row["id"]) for row in rows}


def is_paimon_action_job(job: SourceJob) -> bool:
    return target_job_type(job) == "JAR" and job.main_class.strip() == PAIMON_ACTION_MAIN_CLASS


def is_paimon_cdc_action_job(job: SourceJob) -> bool:
    if not is_paimon_action_job(job) or not job.args.strip():
        return False
    action = normalize_paimon_action_args(job.args).split(maxsplit=1)[0]
    return action in PAIMON_CDC_CONNECTORS


def has_tag(job: SourceJob, tag_name: str) -> bool:
    return any(tag.strip().lower() == tag_name for tag in job.tags.split(","))


def is_cdc_runtime_job(job: SourceJob) -> bool:
    return is_paimon_cdc_action_job(job) or has_tag(job, "cdc") or infer_warehouse_layer(job) == "cdc"


def resolve_platform_jar_resources(jobs: list[SourceJob]) -> dict[str, PlatformJarResource]:
    required: set[str] = set()
    reconcile_managed_dependencies = False
    for job in jobs:
        if is_paimon_action_job(job):
            reconcile_managed_dependencies = True
            required.update(paimon_action_dependency_names(job))
            required.add("paimon-flink-action")
        elif target_job_type(job) == "SQL":
            reconcile_managed_dependencies = True
            required.update(sql_job_dependency_names(job))
    if not reconcile_managed_dependencies:
        return {}
    names = ",".join(sql_literal(name) for name in PLATFORM_JAR_VERSIONS)
    rows = psql_query(
        "SELECT id, resource_name, resource_version, storage_uri FROM rf_flink_jar_resource "
        "WHERE deleted = 0 AND status = 'ACTIVE' AND resource_scope = 'PLATFORM' "
        f"AND resource_name IN ({names})"
    )
    resources = {
        row["resource_name"]: PlatformJarResource(int(row["id"]), row["storage_uri"])
        for row in rows
        if PLATFORM_JAR_VERSIONS.get(row["resource_name"]) == row["resource_version"]
    }
    missing = sorted(required - resources.keys())
    if missing:
        raise SystemExit(
            "Missing active platform JAR resources: " + ", ".join(missing)
            + ". Run make init-system-artifacts first."
        )
    return resources


def normalize_paimon_action_args(args: str) -> str:
    normalized = args.replace(LEGACY_PAIMON_WAREHOUSE, RAYFLOW_PAIMON_WAREHOUSE)
    return format_action_args(split_action_args(normalized))


def split_action_args(args: str) -> list[str]:
    try:
        return shlex.split(args, posix=True)
    except ValueError as exc:
        raise SystemExit(f"Invalid Paimon CDC action args: {exc}") from exc


def format_action_args(args: list[str]) -> str:
    lines: list[str] = []
    index = 0
    while index < len(args):
        token = args[index]
        if index == 0 or not token.startswith("--"):
            lines.append(shell_arg(token))
            index += 1
            continue
        if index + 1 < len(args) and not args[index + 1].startswith("--"):
            lines.append(f"{shell_arg(token)} {shell_arg(args[index + 1])}")
            index += 2
        else:
            lines.append(shell_arg(token))
            index += 1
    return "\n".join(lines)


def shell_arg(value: str) -> str:
    if value == "":
        return "''"
    if re.search(r"\s", value):
        return shlex.quote(value)
    return value


def paimon_action_connector_resource(action: str) -> str | None:
    dependency = PAIMON_CDC_CONNECTORS.get(action)
    if dependency is None and re.match(r"^(mysql|mongodb|postgres|kafka)_sync_", action):
        raise SystemExit(f"Unsupported Paimon CDC action: {action}")
    return dependency[0] if dependency else None


def paimon_action_requires_mysql_driver(action: str) -> bool:
    dependency = PAIMON_CDC_CONNECTORS.get(action)
    return bool(dependency and dependency[1])


def paimon_action_dependency_names(job: SourceJob) -> list[str]:
    action = normalize_paimon_action_args(job.args).split(maxsplit=1)[0] if job.args.strip() else ""
    names = ["paimon-flink", "paimon-s3", "flink-shaded-hadoop-2-uber"]
    connector = paimon_action_connector_resource(action)
    if connector:
        names.append("paimon-flink-cdc")
        names.append(connector)
    if paimon_action_requires_mysql_driver(action):
        names.append("mysql-connector-java")
    return names


def sql_dependency_names(sql: str) -> list[str]:
    normalized = (sql or "").lower()
    names: list[str] = []

    def add(name: str) -> None:
        if name not in names:
            names.append(name)

    if "paimon" in normalized:
        add("paimon-flink")
        add("paimon-s3")
        add("flink-shaded-hadoop-2-uber")
    if "mysql-cdc" in normalized:
        add("flink-sql-connector-mysql-cdc")
        add("mysql-connector-java")
    if "postgres-cdc" in normalized:
        add("flink-sql-connector-postgres-cdc")
    if "mongodb-cdc" in normalized:
        add("flink-sql-connector-mongodb-cdc")
    if "sqlserver-cdc" in normalized:
        add("flink-sql-connector-sqlserver-cdc")
    if ("'kafka'" in normalized or '"kafka"' in normalized or "upsert-kafka" in normalized
            or "flink-sql-connector-kafka" in normalized or "connector-kafka" in normalized):
        add("flink-sql-connector-kafka")
    return names


def sql_job_dependency_names(job: SourceJob) -> list[str]:
    return sql_dependency_names("\n".join((
        job.decoded_sql or "",
        job.app_dependency or "",
        job.sql_dependency or "",
    )))


def job_dependencies(
    job: SourceJob,
    resources: dict[str, PlatformJarResource],
    existing_refs: str = "",
) -> str | None:
    if is_paimon_action_job(job):
        names = paimon_action_dependency_names(job)
    elif target_job_type(job) == "SQL":
        names = sql_job_dependency_names(job)
    else:
        return existing_refs or None

    managed_ids = {str(resource.resource_id) for resource in resources.values()}
    refs = [
        ref.strip()
        for ref in (existing_refs or "").split(",")
        if ref.strip() and ref.strip() not in managed_ids
    ]
    refs.extend(str(resources[name].resource_id) for name in names)
    return ",".join(dict.fromkeys(refs)) or None


def build_description(job: SourceJob) -> str:
    return (job.description or "").strip()


def build_job_tags(job: SourceJob, source_tag: str) -> str:
    tags: list[str] = []
    for tag in job.tags.split(","):
        normalized = tag.strip()
        if normalized and normalized not in tags:
            tags.append(normalized)
    if source_tag and source_tag not in tags:
        tags.append(source_tag)
    return ",".join(tags)


def flink_job_alert_rule(source_tag: str) -> str:
    return "FAILED,CANCELED,FINISHED" if source_tag == "batch" else "FAILED,CANCELED"


def infer_warehouse_layer(job: SourceJob) -> str:
    haystack = f"{job.job_name},{job.tags}".lower()
    for layer in WAREHOUSE_LAYERS:
        if re.search(rf"(^|[^a-z0-9]){re.escape(layer)}([^a-z0-9]|$)", haystack):
            return layer
    return env("TARGET_FALLBACK_LAYER", "other")


def build_job_group(job: SourceJob) -> str:
    explicit_group = os.getenv("TARGET_JOB_GROUP", "").strip()
    if explicit_group:
        return explicit_group
    prefix = os.getenv("TARGET_JOB_GROUP_PREFIX", "").strip("/")
    layer = infer_warehouse_layer(job)
    return f"{prefix}/{layer}" if prefix else layer


def parse_json_object(raw: str, source_name: str) -> dict[str, Any]:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return {f"streampark.{source_name}": raw}
    return parsed if isinstance(parsed, dict) else {f"streampark.{source_name}": parsed}


def parse_dynamic_properties(raw: str) -> dict[str, str]:
    config: dict[str, str] = {}
    if not raw:
        return config
    unparsed: list[str] = []
    for line in raw.splitlines():
        item = line.strip()
        if not item:
            continue
        if item.startswith("-D") and "=" in item:
            key, value = item[2:].split("=", 1)
            if key.strip():
                config[key.strip()] = value.strip()
            continue
        unparsed.append(item)
    if unparsed:
        config["streampark.dynamic_properties"] = "\n".join(unparsed)
    return config


def merged_streampark_flink_config(job: SourceJob) -> dict[str, Any]:
    config: dict[str, Any] = {}
    config.update(parse_json_object(job.options, "options"))
    config.update(parse_json_object(job.hot_params, "hot_params"))
    config.update(parse_dynamic_properties(job.dynamic_properties))
    for key in IGNORED_FLINK_CONFIG_KEYS:
        config.pop(key, None)
    return config


def build_flink_config(job: SourceJob, k8s_application: bool = False) -> str:
    config = merged_streampark_flink_config(job)
    if k8s_application:
        config.pop("state.checkpoints.dir", None)
        config.pop("state.savepoints.dir", None)
        config.pop("execution.checkpointing.dir", None)
        config.pop("execution.checkpointing.savepoint-dir", None)
        for key in K8S_STRUCTURED_RESOURCE_KEYS:
            config.pop(key, None)
    if "pipeline.name" not in config:
        config["pipeline.name"] = job.job_name
    return json.dumps(config, ensure_ascii=False, indent=2, sort_keys=True)


def positive_number(value: Any) -> float | None:
    try:
        parsed = float(str(value).strip())
    except (TypeError, ValueError):
        return None
    return parsed if parsed > 0 else None


def positive_integer(value: Any) -> int | None:
    parsed = positive_number(value)
    return int(parsed) if parsed is not None and parsed.is_integer() else None


def normalize_kubernetes_memory(value: Any) -> str | None:
    raw = str(value or "").strip()
    if not raw:
        return None
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*([a-zA-Z]*)", raw)
    if not match:
        return None
    amount = float(match.group(1))
    unit = match.group(2).lower()
    if amount <= 0:
        return None
    if unit in {"", "m", "mb", "mi", "mib"}:
        if not amount.is_integer():
            return None
        return f"{int(amount)}Mi"
    if unit in {"g", "gb"}:
        if amount.is_integer():
            return f"{int(amount)}Gi"
        mib = amount * 1024
        return f"{int(mib)}Mi" if mib.is_integer() else None
    if unit in {"gi", "gib"}:
        if amount.is_integer():
            return f"{int(amount)}Gi"
        mib = amount * 1024
        return f"{int(mib)}Mi" if mib.is_integer() else None
    if unit in {"k", "kb", "ki", "kib"}:
        return f"{int(amount)}Ki" if amount.is_integer() else None
    if unit in {"t", "tb", "ti", "tib"}:
        return f"{int(amount)}Ti" if amount.is_integer() else None
    return None


def k8s_resource_overrides(job: SourceJob) -> dict[str, Any]:
    config = merged_streampark_flink_config(job)
    job_manager_memory = normalize_kubernetes_memory(config.get("jobmanager.memory.process.size"))
    task_manager_memory = normalize_kubernetes_memory(config.get("taskmanager.memory.process.size"))
    overrides = {
        "job_manager_memory": job_manager_memory,
        "job_manager_cpu": positive_number(config.get("kubernetes.jobmanager.cpu.amount")),
        "task_manager_memory": task_manager_memory,
        "task_manager_cpu": positive_number(config.get("kubernetes.taskmanager.cpu.amount")),
        "task_slots": positive_integer(config.get("taskmanager.numberOfTaskSlots")),
        "parallelism": positive_integer(config.get("parallelism.default")) or job.parallelism or 1,
    }
    key_to_field = {
        "jobmanager.memory.process.size": "job_manager_memory",
        "kubernetes.jobmanager.cpu.amount": "job_manager_cpu",
        "taskmanager.memory.process.size": "task_manager_memory",
        "kubernetes.taskmanager.cpu.amount": "task_manager_cpu",
        "taskmanager.numberOfTaskSlots": "task_slots",
    }
    invalid = [key for key, field in key_to_field.items() if key in config and overrides[field] is None]
    if "parallelism.default" in config and positive_integer(config.get("parallelism.default")) is None:
        invalid.append("parallelism.default")
    if invalid:
        raise RuntimeError(f"Invalid K8s resource config for {job.job_name}: {', '.join(invalid)}")
    return overrides


def target_job_type(job: SourceJob) -> str:
    return "SQL" if job.decoded_sql.strip() else "JAR"


def target_job_runtime(job: SourceJob, context: TargetContext, runtime_mode: str, submit_type: str, execution_mode: str) -> dict[str, Any]:
    job_type = target_job_type(job)
    if is_cdc_runtime_job(job):
        if context.cdc_cluster_id is None:
            raise SystemExit("Target CDC Flink runtime not found. Run setup first or set TARGET_CDC_CLUSTER_ID.")
        return {
            "job_type": job_type,
            "submit_type": "K8S_APPLICATION",
            "execution_mode": "k8s-application",
            "runtime_mode": "STREAMING",
            "cluster_id": context.cdc_cluster_id,
        }
    jar_uses_target_runtime = job_type == "JAR" and runtime_mode == "STREAMING" and submit_type == "K8S_APPLICATION"
    return {
        "job_type": job_type,
        "submit_type": submit_type if job_type == "SQL" or jar_uses_target_runtime else "REST",
        "execution_mode": execution_mode if job_type == "SQL" or jar_uses_target_runtime else "standalone",
        "runtime_mode": runtime_mode,
        "cluster_id": context.cluster_id if job_type == "SQL" or jar_uses_target_runtime else context.jar_cluster_id,
    }


def build_upsert_sql(
    jobs: list[SourceJob],
    variables: list[SourceVariable],
    context: TargetContext,
    existing: dict[str, int],
    existing_dependency_refs: dict[str, str],
    existing_variable_rows: dict[str, int],
    on_conflict: str,
    source_tag: str,
    platform_resources: dict[str, PlatformJarResource],
) -> str:
    submit_type = env("TARGET_SUBMIT_TYPE", "SQL_GATEWAY")
    execution_mode = env("TARGET_EXECUTION_MODE", "standalone")
    runtime_mode = env("TARGET_RUNTIME_MODE", "BATCH").upper()
    if runtime_mode not in {"BATCH", "STREAMING"}:
        raise SystemExit("TARGET_RUNTIME_MODE must be BATCH or STREAMING")
    default_main_class = "com.rayflow.flink.sqlrunner.RayFlowSqlRunner" if submit_type == "K8S_APPLICATION" else ""
    main_class = os.getenv("TARGET_MAIN_CLASS", default_main_class).strip() or None
    now = datetime.now().isoformat(timespec="seconds")

    statements = ["BEGIN;"]
    for variable in variables:
        existing_id = existing_variable_rows.get(variable.variable_name)
        if existing_id:
            if on_conflict == "skip":
                continue
            statements.append(
                "UPDATE rf_variable SET "
                f"variable_value = {sql_literal(variable.variable_value)}, "
                f"description = {sql_literal(variable.description)}, "
                f"updated_at = {sql_literal(now)} "
                f"WHERE id = {existing_id} AND tenant_id = {context.tenant_id} AND deleted = 0;"
            )
        else:
            statements.append(
                "INSERT INTO rf_variable (variable_name, variable_value, description, tenant_id, created_at, updated_at, deleted) "
                "VALUES ("
                f"{sql_literal(variable.variable_name)}, "
                f"{sql_literal(variable.variable_value)}, "
                f"{sql_literal(variable.description)}, "
                f"{context.tenant_id}, "
                f"{sql_literal(now)}, "
                f"{sql_literal(now)}, "
                "0);"
            )

    for job in jobs:
        job_group = build_job_group(job)
        runtime = target_job_runtime(job, context, runtime_mode, submit_type, execution_mode)
        job_type = runtime["job_type"]
        job_main_class = job.main_class if job_type == "JAR" else main_class
        paimon_action = is_paimon_action_job(job)
        job_args = normalize_paimon_action_args(job.args) if paimon_action else job.args
        jar_uri = platform_resources["paimon-flink-action"].storage_uri if paimon_action else None
        dependency_refs = job_dependencies(
            job,
            platform_resources,
            existing_dependency_refs.get(job.job_name, ""),
        )
        k8s_application = runtime["submit_type"] == "K8S_APPLICATION"
        resource_overrides = k8s_resource_overrides(job) if k8s_application else {
            "job_manager_memory": None,
            "job_manager_cpu": None,
            "task_manager_memory": None,
            "task_manager_cpu": None,
            "task_slots": None,
            "parallelism": job.parallelism or 1,
        }
        job_created_by = resolve_job_created_by(job, context)
        common = {
            "job_name": job.job_name,
            "job_group": job_group,
            "job_type": job_type,
            "submit_type": runtime["submit_type"],
            "execution_mode": runtime["execution_mode"],
            "runtime_mode": runtime["runtime_mode"],
            "cluster_id": runtime["cluster_id"],
            "status": "CREATED",
            "content": job.decoded_sql if job_type == "SQL" else "",
            "main_class": job_main_class,
            "args": job_args or None,
            "flink_config": build_flink_config(job, k8s_application),
            "jar_uri": jar_uri,
            "dependency_refs": dependency_refs,
            "parallelism": resource_overrides["parallelism"],
            "job_manager_memory": resource_overrides["job_manager_memory"],
            "job_manager_cpu": resource_overrides["job_manager_cpu"],
            "task_manager_memory": resource_overrides["task_manager_memory"],
            "task_manager_cpu": resource_overrides["task_manager_cpu"],
            "task_slots": resource_overrides["task_slots"],
            "savepoint_path": None,
            "description": build_description(job),
            "job_tags": build_job_tags(job, source_tag),
            "alert_channel_id": context.alert_channel_id,
            "alert_rule": flink_job_alert_rule(source_tag),
            "tenant_id": context.tenant_id,
            "created_by": job_created_by,
            "updated_at": now,
        }
        existing_id = existing.get(job.job_name)
        if existing_id:
            if on_conflict == "skip":
                continue
            assignments = [
                f"job_group = {sql_literal(common['job_group'])}",
                f"job_type = {sql_literal(common['job_type'])}",
                f"submit_type = {sql_literal(common['submit_type'])}",
                f"execution_mode = {sql_literal(common['execution_mode'])}",
                f"runtime_mode = {sql_literal(common['runtime_mode'])}",
                f"cluster_id = {sql_literal(common['cluster_id'])}",
                f"content = {sql_literal(common['content'])}",
                f"main_class = {sql_literal(common['main_class'])}",
                f"args = {sql_literal(common['args'])}",
                f"flink_config = {sql_literal(common['flink_config'])}",
                f"parallelism = {sql_literal(common['parallelism'])}",
                f"job_manager_memory = {sql_literal(common['job_manager_memory'])}",
                f"job_manager_cpu = {sql_literal(common['job_manager_cpu'])}",
                f"task_manager_memory = {sql_literal(common['task_manager_memory'])}",
                f"task_manager_cpu = {sql_literal(common['task_manager_cpu'])}",
                f"task_slots = {sql_literal(common['task_slots'])}",
                f"savepoint_path = {sql_literal(common['savepoint_path'])}",
                f"description = {sql_literal(common['description'])}",
                f"job_tags = {sql_literal(common['job_tags'])}",
                f"alert_channel_id = {sql_literal(common['alert_channel_id'])}",
                f"alert_rule = {sql_literal(common['alert_rule'])}",
                f"created_by = {sql_literal(common['created_by'])}",
                f"updated_at = {sql_literal(now)}",
            ]
            if job_type == "SQL" or paimon_action:
                assignments.append(f"dependency_refs = {sql_literal(common['dependency_refs'])}")
            if paimon_action:
                assignments.extend([
                    f"jar_uri = {sql_literal(common['jar_uri'])}",
                    "application_image = NULL",
                    "publish_status = 'UNPUBLISHED'",
                ])
            statements.append(
                "UPDATE rf_flink_job SET "
                + ", ".join(assignments)
                + f" WHERE id = {existing_id} AND tenant_id = {context.tenant_id} AND deleted = 0;"
            )
        else:
            columns = [
                "job_name",
                "job_group",
                "job_type",
                "submit_type",
                "execution_mode",
                "runtime_mode",
                "cluster_id",
                "status",
                "content",
                "main_class",
                "args",
                "flink_config",
                "jar_uri",
                "dependency_refs",
                "parallelism",
                "job_manager_memory",
                "job_manager_cpu",
                "task_manager_memory",
                "task_manager_cpu",
                "task_slots",
                "savepoint_path",
                "description",
                "job_tags",
                "alert_channel_id",
                "alert_rule",
                "tenant_id",
                "created_by",
                "created_at",
                "updated_at",
            ]
            values = [sql_literal(common.get(column)) for column in columns[:-2]]
            values.extend([sql_literal(now), sql_literal(now)])
            statements.append(
                f"INSERT INTO rf_flink_job ({', '.join(columns)}) VALUES ({', '.join(values)});"
            )
    statements.append("COMMIT;")
    return "\n".join(statements)


def scheduler_node_key(job_name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", job_name.lower()).strip("_")


def scheduler_node_layout(job_names: list[str], edges: list[tuple[str, str]]) -> list[tuple[int, str, int, int]]:
    x_start = int(os.getenv("SCHEDULER_WORKFLOW_LAYOUT_X_START", "80"))
    y_start = int(os.getenv("SCHEDULER_WORKFLOW_LAYOUT_Y_START", "80"))
    x_gap = int(os.getenv("SCHEDULER_WORKFLOW_LAYOUT_X_GAP", "320"))
    y_gap = int(os.getenv("SCHEDULER_WORKFLOW_LAYOUT_Y_GAP", "132"))
    max_rows_per_column = max(1, int(os.getenv("SCHEDULER_WORKFLOW_LAYOUT_MAX_ROWS_PER_COLUMN", "6")))

    job_order = {job_name: index for index, job_name in enumerate(job_names)}
    job_set = set(job_names)
    outgoing: dict[str, list[str]] = {job_name: [] for job_name in job_names}
    indegree: dict[str, int] = {job_name: 0 for job_name in job_names}
    for from_job, to_job in edges:
        if from_job not in job_set or to_job not in job_set:
            continue
        outgoing[from_job].append(to_job)
        indegree[to_job] += 1

    levels: dict[str, int] = {}
    queue = sorted((job_name for job_name in job_names if indegree[job_name] == 0), key=job_order.get)
    while queue:
        current = queue.pop(0)
        current_level = levels.get(current, 0)
        levels[current] = current_level
        for downstream in sorted(outgoing[current], key=job_order.get):
            levels[downstream] = max(levels.get(downstream, 0), current_level + 1)
            indegree[downstream] -= 1
            if indegree[downstream] == 0:
                queue.append(downstream)
                queue.sort(key=job_order.get)

    if len(levels) < len(job_names):
        next_level = max(levels.values(), default=0) + 1
        for job_name in job_names:
            if job_name not in levels:
                levels[job_name] = next_level
                next_level += 1

    grouped: dict[int, list[str]] = {}
    for job_name in job_names:
        grouped.setdefault(levels.get(job_name, 0), []).append(job_name)

    layout: list[tuple[int, str, int, int]] = []
    node_order = 1
    x_column = x_start
    for level in sorted(grouped):
        level_jobs = sorted(grouped[level], key=job_order.get)
        chunks = [level_jobs[index:index + max_rows_per_column] for index in range(0, len(level_jobs), max_rows_per_column)]
        for chunk_index, chunk in enumerate(chunks):
            for row_index, job_name in enumerate(chunk):
                layout.append((node_order, job_name, x_column + chunk_index * x_gap, y_start + row_index * y_gap))
                node_order += 1
        x_column += max(1, len(chunks)) * x_gap
    return layout


def normalize_scheduler_cron(cron: str) -> str:
    fields = cron.strip().split()
    if len(fields) == 7 and fields[-1] in {"*", "?"}:
        return " ".join(fields[:-1])
    return cron


def scheduler_period_from_cron(cron: str | None) -> str:
    if not cron:
        return "手动触发"
    normalized = normalize_scheduler_cron(cron)
    fields = normalized.split()
    if len(fields) >= 3:
        minute = fields[1]
        hour = fields[2]
        if "," in hour:
            return f"每日 {hour.replace(',', ' / ')}:{minute.zfill(2)}"
        if "-" in hour:
            return f"{hour}:{minute.zfill(2)} 每小时"
        if hour.isdigit() and minute.isdigit():
            return f"每日 {hour.zfill(2)}:{minute.zfill(2)}"
    return normalized


def map_scheduler_task_name(task_name: str | None, target_job_names: set[str]) -> str | None:
    if not task_name:
        return None
    normalized = task_name.strip()
    if normalized in target_job_names:
        return normalized
    hyphen_name = normalized.replace("_", "-")
    if hyphen_name in target_job_names:
        return hyphen_name
    return None


def read_dolphinscheduler_workflows(target_jobs: list[SourceJob]) -> list[SchedulerWorkflow]:
    target_job_names = {job.job_name for job in target_jobs}
    whitelist_values = ",".join(sql_literal(name) for name in sorted(SCHEDULER_WORKFLOW_NAMES))
    definition_rows = dolphinscheduler_query(f"""
SELECT
  w.code::text AS code,
  w.name AS workflow_name,
  COALESCE(w.description, '') AS description,
  COALESCE(w.release_state::text, '') AS release_state,
  COALESCE(p.name, '') AS project_name,
  COALESCE(s.crontab, '') AS cron,
  COALESCE(s.timezone_id, '') AS timezone_id
FROM t_ds_workflow_definition w
LEFT JOIN t_ds_project p ON p.code = w.project_code
LEFT JOIN t_ds_schedules s ON s.workflow_definition_code = w.code
WHERE w.flag = 1
  AND w.name IN ({whitelist_values})
ORDER BY w.name
""")
    if not definition_rows:
        return []

    definition_by_code = {row["code"]: row for row in definition_rows}
    code_values = ",".join(sql_literal(code) for code in definition_by_code)
    relation_rows = dolphinscheduler_query(f"""
SELECT
  w.code::text AS workflow_code,
  r.id::text AS relation_id,
  r.pre_task_code::text AS pre_task_code,
  COALESCE(pre.name, '') AS pre_task_name,
  r.post_task_code::text AS post_task_code,
  COALESCE(post.name, '') AS post_task_name
FROM t_ds_workflow_definition w
JOIN t_ds_workflow_task_relation r
  ON r.workflow_definition_code = w.code
 AND r.workflow_definition_version = w.version
LEFT JOIN t_ds_task_definition pre ON pre.code = r.pre_task_code
LEFT JOIN t_ds_task_definition post ON post.code = r.post_task_code
WHERE w.code IN ({code_values})
  AND r.post_task_code <> 0
ORDER BY w.name, r.id
""")
    relations_by_code: dict[str, list[dict[str, str]]] = {}
    for row in relation_rows:
        relations_by_code.setdefault(row["workflow_code"], []).append(row)

    workflows: list[SchedulerWorkflow] = []
    workflow_order = {name: index for index, name in enumerate(workflow["workflow_name"] for workflow in SCHEDULER_WORKFLOWS)}
    for definition in sorted(definition_rows, key=lambda item: workflow_order.get(item["workflow_name"], 9999)):
        workflow_code = definition["code"]
        node_names: list[str] = []
        edges: list[tuple[str, str]] = []
        unmapped_tasks: list[str] = []

        for relation in relations_by_code.get(workflow_code, []):
            post_name = map_scheduler_task_name(relation["post_task_name"], target_job_names)
            if post_name is None:
                unmapped_tasks.append(relation["post_task_name"] or relation["post_task_code"])
                continue
            if post_name not in node_names:
                node_names.append(post_name)

            pre_code = relation["pre_task_code"]
            if pre_code and pre_code != "0":
                pre_name = map_scheduler_task_name(relation["pre_task_name"], target_job_names)
                if pre_name is None:
                    unmapped_tasks.append(relation["pre_task_name"] or pre_code)
                    continue
                if pre_name not in node_names:
                    node_names.append(pre_name)
                edges.append((pre_name, post_name))

        omitted_tasks = sorted(set(unmapped_tasks))
        skipped = not node_names
        skip_reason = ""
        if not node_names:
            skip_reason = "DolphinScheduler 工作流没有可迁移任务节点"

        source_env = (
            os.getenv("DOLPHINSCHEDULER_SOURCE_ENV")
            or os.getenv("STREAMPARK_SOURCE_ENV")
            or ""
        ).strip().upper()
        description = definition["description"].strip() or f"从 {source_env} DolphinScheduler 迁移的 StreamPark 调度工作流。"
        workflows.append(SchedulerWorkflow(
            workflow_name=definition["workflow_name"],
            description=description,
            cron=definition["cron"],
            period=scheduler_period_from_cron(definition["cron"]),
            source_code=workflow_code,
            job_names=node_names,
            edges=edges,
            skipped=skipped,
            skip_reason=skip_reason,
            omitted_tasks=omitted_tasks,
            release_state=definition["release_state"],
            project_name=definition["project_name"],
        ))
    return workflows


def scheduler_workflows_for_source(source_tag: str, jobs: list[SourceJob]) -> list[SchedulerWorkflow]:
    if not should_migrate_scheduler_workflows(source_tag):
        return []
    return read_dolphinscheduler_workflows(jobs)


def should_migrate_scheduler_workflows(source_tag: str) -> bool:
    enabled = os.getenv("MIGRATE_SCHEDULER_WORKFLOWS", "1").lower() not in {"0", "false", "no"}
    return enabled and source_tag == "batch"


def build_scheduler_workflow_sql(context: TargetContext, source_tag: str, workflows: list[SchedulerWorkflow]) -> str:
    if not should_migrate_scheduler_workflows(source_tag):
        return ""

    workflow_on_conflict = os.getenv("SCHEDULER_WORKFLOW_ON_CONFLICT", "skip").lower()
    if workflow_on_conflict not in {"skip", "update"}:
        raise SystemExit("SCHEDULER_WORKFLOW_ON_CONFLICT must be skip or update")

    timezone = os.getenv("TARGET_SCHEDULER_TIMEZONE", "Asia/Shanghai")
    now = datetime.now().isoformat(timespec="seconds")
    blocks: list[str] = []
    for workflow in workflows:
        if workflow.skipped:
            continue
        job_names = workflow.job_names
        workflow_cron = normalize_scheduler_cron(workflow.cron)
        missing_check_values = ",".join(f"({sql_literal(name)})" for name in job_names)
        node_layout = scheduler_node_layout(job_names, workflow.edges)
        node_values = ",\n      ".join(
            f"({node_order}, {sql_literal(scheduler_node_key(job_name))}, {sql_literal(job_name)}, {position_x}, {position_y})"
            for node_order, job_name, position_x, position_y in node_layout
        )
        edge_values = ",\n      ".join(
            f"({sql_literal(scheduler_node_key(from_job))}, {sql_literal(scheduler_node_key(to_job))})"
            for from_job, to_job in workflow.edges
        )
        edge_insert = (
            """
  WITH edge_defs(from_node_key, to_node_key) AS (
    VALUES
      {edge_values}
  )
  INSERT INTO rf_scheduler_workflow_edge (
    workflow_id, from_node_key, to_node_key, strategy, tenant_id
  )
  SELECT v_workflow_id, from_node_key, to_node_key, 'WAIT_SUCCESS', v_tenant_id
  FROM edge_defs;
""".format(edge_values=edge_values)
            if edge_values
            else ""
        )
        blocks.append(f"""
DO $scheduler_workflow$
DECLARE
  v_tenant_id BIGINT := {context.tenant_id};
  v_user_id BIGINT := {context.created_by};
  v_channel_id BIGINT := {context.alert_channel_id};
  v_workflow_id BIGINT;
  v_version_id BIGINT;
  v_missing_jobs TEXT[];
  v_workflow_on_conflict TEXT := {sql_literal(workflow_on_conflict)};
  v_seed_workflow_definition BOOLEAN := FALSE;
BEGIN
  WITH expected(job_name) AS (
    VALUES {missing_check_values}
  )
  SELECT array_agg(e.job_name ORDER BY e.job_name) INTO v_missing_jobs
  FROM expected e
  WHERE NOT EXISTS (
    SELECT 1
    FROM rf_flink_job j
    WHERE j.tenant_id = v_tenant_id
      AND j.job_name = e.job_name
      AND j.deleted = 0
  );

  IF array_length(v_missing_jobs, 1) IS NOT NULL THEN
    RAISE EXCEPTION '缺少调度工作流 {workflow.workflow_name} 的 RayFlow 作业: %', array_to_string(v_missing_jobs, ', ');
  END IF;

  SELECT id INTO v_workflow_id
  FROM rf_scheduler_workflow
  WHERE tenant_id = v_tenant_id
    AND workflow_name = {sql_literal(workflow.workflow_name)}
    AND deleted = 0
  LIMIT 1;

  IF v_workflow_id IS NULL THEN
    INSERT INTO rf_scheduler_workflow (
      workflow_name, description, cron, period, timezone, status, execution_mode,
      failure_strategy, concurrent_policy, alert_channel_id, alert_rule, tenant_id,
      created_by, created_at, updated_at
    )
    VALUES (
      {sql_literal(workflow.workflow_name)},
      {sql_literal(workflow.description)},
      {sql_literal(workflow_cron)},
      {sql_literal(workflow.period)},
      {sql_literal(timezone)},
      'PAUSED',
      'TOPOLOGY',
      'BLOCK_ALL',
      'SERIAL_RUNS',
      v_channel_id,
      'FAILED,CANCELED,TRIGGER_FAILED,SUCCESS',
      v_tenant_id,
      v_user_id,
      {sql_literal(now)},
      {sql_literal(now)}
    )
    RETURNING id INTO v_workflow_id;
    v_seed_workflow_definition := TRUE;
  ELSIF v_workflow_on_conflict = 'update' THEN
    UPDATE rf_scheduler_workflow
    SET description = {sql_literal(workflow.description)},
        cron = {sql_literal(workflow_cron)},
        period = {sql_literal(workflow.period)},
        timezone = {sql_literal(timezone)},
        status = 'PAUSED',
        execution_mode = 'TOPOLOGY',
        failure_strategy = 'BLOCK_ALL',
        concurrent_policy = 'SERIAL_RUNS',
        alert_channel_id = v_channel_id,
        alert_rule = 'FAILED,CANCELED,TRIGGER_FAILED,SUCCESS',
        updated_at = {sql_literal(now)}
    WHERE id = v_workflow_id;
  END IF;

  IF v_seed_workflow_definition OR v_workflow_on_conflict = 'update' THEN
    UPDATE rf_scheduler_workflow_node
    SET deleted = 1, updated_at = {sql_literal(now)}
    WHERE workflow_id = v_workflow_id
      AND tenant_id = v_tenant_id;

    UPDATE rf_scheduler_workflow_edge
    SET deleted = 1, updated_at = {sql_literal(now)}
    WHERE workflow_id = v_workflow_id
      AND tenant_id = v_tenant_id;

    UPDATE rf_scheduler_workflow_variable
    SET deleted = 1, updated_at = {sql_literal(now)}
    WHERE workflow_id = v_workflow_id
      AND tenant_id = v_tenant_id;

    WITH node_defs(node_order, node_key, job_name, position_x, position_y) AS (
      VALUES
        {node_values}
    )
    INSERT INTO rf_scheduler_workflow_node (
      workflow_id, node_key, flink_job_id, job_name, job_type, max_retries,
      retry_interval, timeout_minutes, on_timeout, execution_enabled, position_x, position_y,
      tenant_id, created_at, updated_at
    )
    SELECT
      v_workflow_id,
      nd.node_key,
      j.id,
      j.job_name,
      j.job_type,
      1,
      60,
      120,
      'ALARM_ONLY',
      TRUE,
      nd.position_x,
      nd.position_y,
      v_tenant_id,
      {sql_literal(now)},
      {sql_literal(now)}
    FROM node_defs nd
    JOIN rf_flink_job j
      ON j.tenant_id = v_tenant_id
     AND j.job_name = nd.job_name
     AND j.deleted = 0
    ORDER BY nd.node_order;
{edge_insert}

    SELECT id INTO v_version_id
    FROM rf_scheduler_workflow_version
    WHERE workflow_id = v_workflow_id
      AND tenant_id = v_tenant_id
      AND version_no = 1
      AND deleted = 0
    LIMIT 1;

    IF v_version_id IS NULL THEN
      INSERT INTO rf_scheduler_workflow_version (
        workflow_id, version_no, version_name, snapshot_json, remark, tenant_id,
        created_by, created_at, updated_at
      )
      VALUES (
        v_workflow_id,
        1,
        'V1',
        '{{}}',
        {sql_literal("从 StreamPark 迁移生成的调度编排")},
        v_tenant_id,
        v_user_id,
        {sql_literal(now)},
        {sql_literal(now)}
      )
      RETURNING id INTO v_version_id;
    END IF;

    UPDATE rf_scheduler_workflow_version
    SET version_name = 'V1',
        snapshot_json = jsonb_build_object(
        'workflow', jsonb_build_object(
          'id', v_workflow_id,
          'workflowName', {sql_literal(workflow.workflow_name)},
          'description', {sql_literal(workflow.description)},
          'cron', {sql_literal(workflow_cron)},
          'period', {sql_literal(workflow.period)},
          'timezone', {sql_literal(timezone)},
          'status', 'PAUSED',
          'executionMode', 'TOPOLOGY',
          'failureStrategy', 'BLOCK_ALL',
          'concurrentPolicy', 'SERIAL_RUNS',
          'alertChannelId', v_channel_id,
          'alertRule', 'FAILED,CANCELED,TRIGGER_FAILED,SUCCESS',
          'nodeCount', {len(job_names)},
          'latestVersion', 'V1',
          'latestExecutionStatus', NULL,
          'source', jsonb_build_object(
            'system', 'DolphinScheduler',
            'workflowCode', {sql_literal(workflow.source_code)}
          )
        ),
        'nodes', (
          SELECT jsonb_agg(jsonb_build_object(
            'nodeKey', n.node_key,
            'flinkJobId', n.flink_job_id,
            'jobName', n.job_name,
            'jobType', n.job_type,
            'maxRetries', n.max_retries,
            'retryInterval', n.retry_interval,
            'timeoutMinutes', n.timeout_minutes,
            'onTimeout', n.on_timeout,
            'executionEnabled', n.execution_enabled,
            'positionX', n.position_x,
            'positionY', n.position_y
          ) ORDER BY n.id)
          FROM rf_scheduler_workflow_node n
          WHERE n.workflow_id = v_workflow_id
            AND n.tenant_id = v_tenant_id
            AND n.deleted = 0
        ),
        'edges', (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'fromNodeKey', e.from_node_key,
            'toNodeKey', e.to_node_key,
            'strategy', e.strategy
          ) ORDER BY e.id), '[]'::jsonb)
          FROM rf_scheduler_workflow_edge e
          WHERE e.workflow_id = v_workflow_id
            AND e.tenant_id = v_tenant_id
            AND e.deleted = 0
        ),
        'variables', '[]'::jsonb
        )::text,
        remark = {sql_literal("从 StreamPark 迁移生成的调度编排")},
        updated_at = {sql_literal(now)}
    WHERE id = v_version_id;
  END IF;
END $scheduler_workflow$;
""")
    return "\n".join(blocks)


def report_path() -> Path:
    report_path = Path(os.getenv("REPORT_PATH", str(REPORT_PATH)))
    if not report_path.is_absolute():
        report_path = ROOT_DIR / report_path
    return report_path


def write_report(report: dict[str, Any]) -> None:
    path = report_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")


def target_job_group_summary(jobs: list[SourceJob]) -> dict[str, int]:
    groups: dict[str, int] = {}
    for job in jobs:
        group = build_job_group(job)
        groups[group] = groups.get(group, 0) + 1
    return dict(sorted(groups.items()))


def target_job_type_summary(jobs: list[SourceJob]) -> dict[str, int]:
    types: dict[str, int] = {}
    for job in jobs:
        job_type = target_job_type(job)
        types[job_type] = types.get(job_type, 0) + 1
    return dict(sorted(types.items()))


def build_job_report(
    job: SourceJob,
    context: TargetContext,
    runtime_mode: str,
    submit_type: str,
    execution_mode: str,
    existing: dict[str, int],
    to_insert: list[SourceJob],
    on_conflict: str,
) -> dict[str, Any]:
    runtime = target_job_runtime(job, context, runtime_mode, submit_type, execution_mode)
    return {
        "source_id": job.source_id,
        "source_creator": job.source_creator,
        "target_created_by": resolve_job_created_by(job, context),
        "job_name": job.job_name,
        "tags": job.tags,
        "sql_id": job.sql_id,
        "sql_version": job.sql_version,
        "target_job_type": runtime["job_type"],
        "target_submit_type": runtime["submit_type"],
        "target_execution_mode": runtime["execution_mode"],
        "target_runtime_mode": runtime["runtime_mode"],
        "target_cluster_id": runtime["cluster_id"],
        "decoded_sql_length": len(job.decoded_sql),
        "jar": job.jar,
        "main_class": job.main_class,
        "args_present": bool(job.args),
        "options_present": bool(job.options),
        "hot_params_present": bool(job.hot_params),
        "dynamic_properties_present": bool(job.dynamic_properties),
        "target_job_group": build_job_group(job),
        "action": "insert" if job in to_insert else ("skip" if on_conflict == "skip" else "update"),
        "target_id": existing.get(job.job_name),
    }


def main() -> int:
    tag = env("SOURCE_TAG", "batch")
    on_conflict = env("ON_CONFLICT", "update").lower()
    if on_conflict not in {"skip", "update"}:
        raise SystemExit("ON_CONFLICT must be skip or update")

    jobs = read_source_jobs(tag)
    source_variable_names = extract_variable_names(jobs)
    variables = read_source_variables(source_variable_names)
    found_variable_names = {variable.variable_name for variable in variables}
    missing_variable_names = [name for name in source_variable_names if name not in found_variable_names]
    context = resolve_target_context(jobs)
    platform_resources = resolve_platform_jar_resources(jobs)
    scheduler_workflows = scheduler_workflows_for_source(tag, jobs)
    job_names = [job.job_name for job in jobs]
    existing = existing_jobs(context, job_names)
    existing_dependency_refs = existing_job_dependency_refs(context, job_names)
    existing_variable_rows = existing_variables(context, [variable.variable_name for variable in variables])
    to_update = [job for job in jobs if job.job_name in existing]
    to_insert = [job for job in jobs if job.job_name not in existing]
    to_skip = to_update if on_conflict == "skip" else []
    variables_to_update = [variable for variable in variables if variable.variable_name in existing_variable_rows]
    variables_to_insert = [variable for variable in variables if variable.variable_name not in existing_variable_rows]
    report_runtime_mode = env("TARGET_RUNTIME_MODE", "BATCH").upper()
    report_submit_type = env("TARGET_SUBMIT_TYPE", "SQL_GATEWAY")
    report_execution_mode = env("TARGET_EXECUTION_MODE", "standalone")
    report_scheduler_workflow_on_conflict = os.getenv("SCHEDULER_WORKFLOW_ON_CONFLICT", "skip").lower()

    report = {
        "dry_run": is_dry_run(),
        "source_tag": tag,
        "source_count": len(jobs),
        "target": {
            "tenant_slug": context.tenant_slug,
            "tenant_id": context.tenant_id,
            "cluster_id": context.cluster_id,
            "jar_cluster_id": context.jar_cluster_id,
            "cdc_cluster_id": context.cdc_cluster_id,
            "created_by": context.created_by,
            "alert_channel_id": context.alert_channel_id,
            "runtime_mode": report_runtime_mode,
            "submit_type": report_submit_type,
            "execution_mode": report_execution_mode,
            "job_groups": target_job_group_summary(jobs),
            "job_types": target_job_type_summary(jobs),
        },
        "on_conflict": on_conflict,
        "to_insert": len(to_insert),
        "to_update": 0 if on_conflict == "skip" else len(to_update),
        "to_skip": len(to_skip),
        "variables": {
            "source_names": source_variable_names,
            "source_count": len(variables),
            "missing_source_names": missing_variable_names,
            "to_insert": len(variables_to_insert),
            "to_update": 0 if on_conflict == "skip" else len(variables_to_update),
            "to_skip": len(variables_to_update) if on_conflict == "skip" else 0,
        },
        "scheduler_workflows": [
            {
                "workflow_name": workflow.workflow_name,
                "source_code": workflow.source_code,
                "cron": normalize_scheduler_cron(workflow.cron),
                "job_count": len(workflow.job_names),
                "enabled": should_migrate_scheduler_workflows(tag),
                "on_conflict": report_scheduler_workflow_on_conflict,
                "source": "dolphinscheduler",
                "release_state": workflow.release_state,
                "project_name": workflow.project_name,
                "skipped": workflow.skipped,
                "skip_reason": workflow.skip_reason,
                "omitted_tasks": workflow.omitted_tasks or [],
            }
            for workflow in scheduler_workflows
        ],
        "jobs": [
            build_job_report(
                job,
                context,
                report_runtime_mode,
                report_submit_type,
                report_execution_mode,
                existing,
                to_insert,
                on_conflict,
            )
            for job in jobs
        ],
    }
    write_report(report)

    print(json.dumps({k: v for k, v in report.items() if k != "jobs"}, ensure_ascii=False, indent=2))
    print(f"Report: {report_path().relative_to(ROOT_DIR)}")

    if is_dry_run():
        print("DRY_RUN=1, no changes written.")
        return 0

    sql = build_upsert_sql(
        jobs,
        variables,
        context,
        existing,
        existing_dependency_refs,
        existing_variable_rows,
        on_conflict,
        tag,
        platform_resources,
    )
    scheduler_sql = build_scheduler_workflow_sql(context, tag, scheduler_workflows)
    psql_execute(sql + ("\n" + scheduler_sql if scheduler_sql else ""))
    print("Migration completed.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
