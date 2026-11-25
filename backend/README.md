# Backend organization and code conventions

## Module ownership

- `rayflow-common`: shared response and exception contracts; no dependency on server services.
- `rayflow-flink-core`: Flink integration and client capabilities.
- `rayflow-flink-sql-runner`: the SQL runner deployed with Flink jobs.
- `rayflow-server`: HTTP controllers, business services, persistence, and platform orchestration.

Inside the server, controllers handle HTTP contracts and workspace permission declarations. Services validate tenant ownership and orchestrate business operations. Mappers own persistence. Keep integration-specific code near its domain, such as `service/dependency`, `service/submit`, and `service/lineage`.

Job lineage owns the graph, extractors, and stored edges. Saving a job and refreshing its edges share a transaction. Scheduler snapshots retain field presence so execution and rollback can distinguish missing legacy settings from explicitly cleared values. Workflow names, schedules, and enable states are live settings.

`JobRuntimeService` coordinates submission and cancellation. `FlinkJobRecoveryService` reattaches existing runtime jobs, and `PaimonStartupPolicy` validates startup overrides before building SQL or runner arguments. Shell and StarRocks asynchronous starts return the execution created by the local runner.

`SchedulerWorkflowRunner` orders DAG nodes and handles workflow outcomes. `SchedulerNodeExecutor` owns node-specific execution, cancellation, and retry rules. `SchedulerExecutionState` owns conditional workflow execution updates.

## Naming and readability

- Java packages use lowercase names matching their directories; class and file names use PascalCase, methods and locals use camelCase, constants use UPPER_SNAKE_CASE.
- Name helpers for the policy they implement. Avoid generic helper classes when the code has a single domain owner.
- Prefer explicit imports and named constants for repeated limits and storage prefixes in changed code.
- Split services by responsibility when adding functionality; file length alone is not a reason to move code or introduce another abstraction.
- Remove unused methods only after checking production callers, tests, framework annotations, and reflection. Public HTTP fields and generated SDK names are compatibility contracts.

## Compatibility and resources

- Resolve workspace access before reading or mutating resources. A valid S3 URI does not establish authorization.
- Preserve existing resource IDs, object paths, checksum semantics, and version fallback behavior during cleanup.
- Keep legacy data readers while their stored data remains supported, even when old write paths are unused.
- Close streams with try-with-resources, release temporary objects, and preserve the distinction between a missing object and a storage failure.
- Do not rewrite released database migrations. Follow the [migration rules](rayflow-server/src/main/resources/db/migration/README.md).

## Checks

From the repository root, `make check-backend` runs the backend Maven test reactor and migration checks. From `backend`, use `mvn test` for all four modules. Database integration tests may require explicit environment configuration; report skipped tests rather than treating them as verified.

`BackendArchitectureTest` checks Java package names against the source directories and verifies the production import boundaries between the four Maven modules.

For API contract changes, regenerate the frontend SDK with `make gen-sdk` and check its diff. Pure internal refactors should preserve the HTTP contract.
