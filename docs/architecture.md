# RayFlow Architecture

RayFlow is organized into the following modules:

- `backend`: Spring Boot API service and Flink integration modules.
- `frontend/admin`: Next.js management console.
- `frontend/docs`: VitePress documentation site.
- `frontend/website`: Next.js public website.
- `deploy`: Docker, Nginx, and production deployment templates.

Core domains:

- Flink, StarRocks SQL, and Shell jobs; runtimes, SQL preview, Savepoint, and job state sync.
- Scheduler workflows, workflow versions, executions, node logs, and execution logs.
- Resource Center: Paimon Catalogs, Fluss clusters/topics, StarRocks connections, Flink runtimes, and Flink JAR resources.
- Development: job variables and job templates.
- Settings Center: notification channels, timezone, workspace members and roles, and OpenAI-compatible model provider config.
- Platform settings: Flink dependency components, resource publication, and built-in runtime startup manifests.
- Tenants and users.

The current Flink execution model is:

```text
RayFlow -> Flink REST API / SQL Gateway -> existing Flink runtime
RayFlow -> Kubernetes Operator -> Flink Application deployment
```

Flink JAR resources are stored in S3-compatible object storage. JAR jobs use the selected S3 JAR as the main artifact; REST jobs pass selected JARs through Flink's `pipeline.jars` configuration; SQL Gateway jobs load selected JARs through `ADD JAR`.

StarRocks SQL jobs execute through a configured StarRocks connection. Shell jobs execute through a configured server connection.

Implementation conventions are maintained in [the frontend architecture guide](../frontend/admin/src/README.md), [the backend guide](../backend/README.md), and [the database migration rules](../backend/rayflow-server/src/main/resources/db/migration/README.md).
