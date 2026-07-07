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
import subprocess
import sys
import zlib
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any


ROOT_DIR = Path(__file__).resolve().parents[1]
REPORT_PATH = ROOT_DIR / "tmp" / "streampark-job-migration-report.json"

DEFAULT_STREAMPARK_HOST = "192.168.103.113"
DEFAULT_STREAMPARK_PORT = "3306"
DEFAULT_STREAMPARK_USER = "root"
DEFAULT_STREAMPARK_PASSWORD = "@dakewe2022"
DEFAULT_STREAMPARK_DATABASE = "streampark"
DEFAULT_TARGET_CLUSTER_NAME = "内置"


@dataclass
class SourceJob:
    source_id: int
    job_name: str
    tags: str
    description: str | None
    parallelism: int | None
    streampark_version_id: int | None
    sql_id: int
    sql_version: int | None
    decoded_sql: str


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
    created_by: int | None


def env(name: str, default: str | None = None) -> str:
    value = os.getenv(name, default)
    if value is None or value == "":
        raise SystemExit(f"Missing required env: {name}")
    return value


def is_dry_run() -> bool:
    return os.getenv("DRY_RUN", "0").lower() not in {"0", "false", "no"}


def mysql_query(sql: str) -> list[dict[str, str]]:
    command = [
        env("MYSQL_BIN", "mysql"),
        "-h",
        env("STREAMPARK_HOST", DEFAULT_STREAMPARK_HOST),
        "-P",
        env("STREAMPARK_PORT", DEFAULT_STREAMPARK_PORT),
        "-u",
        env("STREAMPARK_USER", DEFAULT_STREAMPARK_USER),
        "--batch",
        "--raw",
        "--default-character-set=utf8mb4",
        env("STREAMPARK_DATABASE", DEFAULT_STREAMPARK_DATABASE),
        "-e",
        sql,
    ]
    mysql_env = os.environ.copy()
    mysql_env["MYSQL_PWD"] = env("STREAMPARK_PASSWORD", DEFAULT_STREAMPARK_PASSWORD)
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


def psql_command() -> list[str]:
    container = os.getenv("RAYFLOW_PG_CONTAINER", "rayflow_postgres_dev")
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


def mysql_nullable(value: str | None) -> str | None:
    if value is None or value == "NULL":
        return None
    return value


def read_source_jobs(tag: str) -> list[SourceJob]:
    # target_type=2 is StreamPark SQL content. Pick one effective row per app.
    sql = f"""
SELECT
  a.id AS source_id,
  a.job_name,
  a.tags,
  a.description,
  COALESCE(NULLIF(a.total_task, 0), NULLIF(a.total_slot, 0), 1) AS parallelism,
  a.version_id AS streampark_version_id,
  s.id AS sql_id,
  s.version AS sql_version,
  s.sql AS encoded_sql
FROM t_flink_app a
JOIN t_flink_effective e
  ON e.id = (
    SELECT e2.id
    FROM t_flink_effective e2
    WHERE e2.app_id = a.id AND e2.target_type = 2
    ORDER BY e2.create_time DESC, e2.id DESC
    LIMIT 1
  )
JOIN t_flink_sql s ON s.id = e.target_id
WHERE FIND_IN_SET({sql_literal(tag)}, a.tags) > 0
ORDER BY a.id
"""
    rows = mysql_query(sql)
    jobs: list[SourceJob] = []
    for row in rows:
        try:
            decoded = decode_streampark_sql(row["encoded_sql"])
        except Exception as exc:
            raise RuntimeError(f"Failed to decode StreamPark SQL for app_id={row['source_id']}: {exc}") from exc
        jobs.append(
            SourceJob(
                source_id=int(row["source_id"]),
                job_name=row["job_name"],
                tags=mysql_nullable(row.get("tags")) or "",
                description=mysql_nullable(row.get("description")),
                parallelism=int(row["parallelism"]) if mysql_nullable(row.get("parallelism")) else None,
                streampark_version_id=int(row["streampark_version_id"])
                if mysql_nullable(row.get("streampark_version_id"))
                else None,
                sql_id=int(row["sql_id"]),
                sql_version=int(row["sql_version"]) if mysql_nullable(row.get("sql_version")) else None,
                decoded_sql=decoded,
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
                variable_value=variable_value,
                description=description.strip(),
            )
        )
        seen.add(variable_name)
    return variables


def extract_variable_names(jobs: list[SourceJob]) -> list[str]:
    names: set[str] = set()
    for job in jobs:
        names.update(match.strip() for match in re.findall(r"\$\{([^}]+)}", job.decoded_sql) if match.strip())
    extra_names = [
        name.strip()
        for name in os.getenv("SOURCE_VARIABLE_NAMES", "").split(",")
        if name.strip()
    ]
    names.update(extra_names)
    return sorted(names)


def resolve_target_context() -> TargetContext:
    tenant_slug = env("TARGET_TENANT_SLUG", "default")
    tenant_rows = psql_query(
        "SELECT id FROM rf_tenant "
        f"WHERE deleted = 0 AND tenant_slug = {sql_literal(tenant_slug)} LIMIT 1"
    )
    if not tenant_rows:
        raise SystemExit(f"Target tenant not found: {tenant_slug}")
    tenant_id = int(tenant_rows[0]["id"])

    cluster_id_raw = os.getenv("TARGET_CLUSTER_ID")
    if cluster_id_raw:
        cluster_id = int(cluster_id_raw)
        cluster_rows = psql_query(
            "SELECT id FROM rf_flink_cluster "
            f"WHERE deleted = 0 AND id = {cluster_id} "
            f"AND (tenant_id = {tenant_id} OR cluster_scope = 'PLATFORM') LIMIT 1"
        )
    else:
        cluster_name = env("TARGET_CLUSTER_NAME", DEFAULT_TARGET_CLUSTER_NAME)
        cluster_rows = psql_query(
            "SELECT id FROM rf_flink_cluster "
            f"WHERE deleted = 0 AND cluster_name = {sql_literal(cluster_name)} "
            "AND cluster_scope = 'PLATFORM' "
            "ORDER BY id LIMIT 1"
        )
    if not cluster_rows:
        raise SystemExit("Target built-in Flink runtime not found. Set TARGET_CLUSTER_ID or TARGET_CLUSTER_NAME explicitly.")
    cluster_id = int(cluster_rows[0]["id"])

    user_rows = psql_query(
        "SELECT tu.user_id AS id FROM rf_tenant_user tu "
        "JOIN rf_user u ON u.id = tu.user_id AND u.deleted = 0 "
        f"WHERE tu.deleted = 0 AND tu.tenant_id = {tenant_id} "
        "ORDER BY CASE WHEN tu.tenant_role = 'ADMIN' THEN 0 ELSE 1 END, tu.user_id LIMIT 1"
    )
    created_by = int(user_rows[0]["id"]) if user_rows else None
    if os.getenv("TARGET_USER_ID"):
        created_by = int(os.getenv("TARGET_USER_ID", "0"))

    return TargetContext(
        tenant_id=tenant_id,
        tenant_slug=tenant_slug,
        cluster_id=cluster_id,
        created_by=created_by,
    )


def existing_jobs(context: TargetContext, names: list[str]) -> dict[str, int]:
    if not names:
        return {}
    values = ",".join(sql_literal(name) for name in names)
    rows = psql_query(
        "SELECT job_name, id FROM rf_flink_job "
        f"WHERE deleted = 0 AND tenant_id = {context.tenant_id} AND job_name IN ({values})"
    )
    return {row["job_name"]: int(row["id"]) for row in rows}


def existing_variables(context: TargetContext, names: list[str]) -> dict[str, int]:
    if not names:
        return {}
    values = ",".join(sql_literal(name) for name in names)
    rows = psql_query(
        "SELECT variable_name, id FROM rf_variable "
        f"WHERE deleted = 0 AND tenant_id = {context.tenant_id} AND variable_name IN ({values})"
    )
    return {row["variable_name"]: int(row["id"]) for row in rows}


def build_description(job: SourceJob) -> str:
    return (job.description or "").strip()


def build_upsert_sql(
    jobs: list[SourceJob],
    variables: list[SourceVariable],
    context: TargetContext,
    existing: dict[str, int],
    existing_variable_rows: dict[str, int],
    on_conflict: str,
) -> str:
    submit_type = env("TARGET_SUBMIT_TYPE", "SQL_GATEWAY")
    execution_mode = env("TARGET_EXECUTION_MODE", "standalone")
    runtime_mode = env("TARGET_RUNTIME_MODE", "BATCH").upper()
    if runtime_mode not in {"BATCH", "STREAMING"}:
        raise SystemExit("TARGET_RUNTIME_MODE must be BATCH or STREAMING")
    job_group = target_job_group()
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
        common = {
            "job_name": job.job_name,
            "job_group": job_group,
            "job_type": "SQL",
            "submit_type": submit_type,
            "execution_mode": execution_mode,
            "runtime_mode": runtime_mode,
            "cluster_id": context.cluster_id,
            "status": "CREATED",
            "content": job.decoded_sql,
            "main_class": None,
            "args": None,
            "parallelism": job.parallelism or 1,
            "savepoint_path": None,
            "description": build_description(job),
            "tenant_id": context.tenant_id,
            "created_by": context.created_by,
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
                f"parallelism = {sql_literal(common['parallelism'])}",
                f"savepoint_path = {sql_literal(common['savepoint_path'])}",
                f"description = {sql_literal(common['description'])}",
                f"updated_at = {sql_literal(now)}",
            ]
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
                "parallelism",
                "savepoint_path",
                "description",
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


def write_report(report: dict[str, Any]) -> None:
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")


def target_job_group() -> str:
    return env("TARGET_JOB_GROUP", "batch")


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
    context = resolve_target_context()
    existing = existing_jobs(context, [job.job_name for job in jobs])
    existing_variable_rows = existing_variables(context, [variable.variable_name for variable in variables])
    to_update = [job for job in jobs if job.job_name in existing]
    to_insert = [job for job in jobs if job.job_name not in existing]
    to_skip = to_update if on_conflict == "skip" else []
    variables_to_update = [variable for variable in variables if variable.variable_name in existing_variable_rows]
    variables_to_insert = [variable for variable in variables if variable.variable_name not in existing_variable_rows]

    report = {
        "dry_run": is_dry_run(),
        "source_tag": tag,
        "source_count": len(jobs),
        "target": {
            "tenant_slug": context.tenant_slug,
            "tenant_id": context.tenant_id,
            "cluster_id": context.cluster_id,
            "created_by": context.created_by,
            "job_group": target_job_group(),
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
        "jobs": [
            {
                "source_id": job.source_id,
                "job_name": job.job_name,
                "tags": job.tags,
                "sql_id": job.sql_id,
                "sql_version": job.sql_version,
                "decoded_sql_length": len(job.decoded_sql),
                "action": "insert" if job in to_insert else ("skip" if on_conflict == "skip" else "update"),
                "target_id": existing.get(job.job_name),
            }
            for job in jobs
        ],
    }
    write_report(report)

    print(json.dumps({k: v for k, v in report.items() if k != "jobs"}, ensure_ascii=False, indent=2))
    print(f"Report: {REPORT_PATH.relative_to(ROOT_DIR)}")

    if is_dry_run():
        print("DRY_RUN=1, no changes written.")
        return 0

    sql = build_upsert_sql(jobs, variables, context, existing, existing_variable_rows, on_conflict)
    psql_execute(sql)
    print("Migration completed.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
