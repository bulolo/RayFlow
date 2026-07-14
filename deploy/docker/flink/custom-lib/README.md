# Flink custom libraries

Put managed and custom Flink extension JAR sources in this directory. The backend
uses these files to register system artifacts, while `make prepare-flink-runtime`
builds the cluster-wide runtime directory at `build/flink-runtime/lib/rayflow`.
The Flink Compose service mounts that generated directory directly at
`/opt/flink/lib/rayflow`; it does not read this classified source tree directly.

Directory layout:

```text
custom-lib/
  rayflow/      RayFlow-managed runtime jars. `make setup-flink-paimon` owns this tree.
    paimon/     Paimon runtime, action, and CDC action implementation jars
    cdc/        Flink CDC SQL connector jars
    messaging/  Message queue SQL connector jars, such as Kafka
    jdbc/       JDBC database drivers
    filesystem/ Hadoop/filesystem integration jars
  custom/       User-provided jars. This tree is never cleaned by setup.
```

Use the project command to prepare the default local runtime dependencies:

```bash
make setup-flink-paimon
```

Downloaded JARs are local build inputs and are not committed to Git. Compose startup
ensures the manifest dependencies exist automatically; this command can prefetch them.

Build the exact cluster-wide baseline directory for an external Standalone cluster:

```bash
make prepare-flink-runtime
```

Copy `build/flink-runtime/lib/rayflow` to `<FLINK_HOME>/lib/rayflow` on the
SQL Gateway (when separately deployed), JobManager, and every TaskManager node.
The S3 plugin is not part of that directory: enable the matching JAR separately
from each target Flink distribution's own `opt/` directory. Official Flink Docker
images can use the `ENABLE_BUILT_IN_PLUGINS` container environment variable when
their original entrypoint is retained; other deployments copy the JAR to `plugins/`.

In an interactive terminal, the command prompts for versions and lets you press Enter
to use defaults. In CI or non-interactive shells, it uses defaults automatically.

The default profile reads the verified matrix from
`backend/rayflow-server/src/main/resources/flink-runtime-manifest.properties`.
Override versions non-interactively only when validating a different compatible matrix:

```bash
make setup-flink-paimon RAYFLOW_FLINK_VERSION=2.2.1 RAYFLOW_PAIMON_VERSION=1.4.2 RAYFLOW_FLINK_CDC_VERSION=3.6.0-2.2
```

Minor-line values such as `2.2` are resolved to the latest available patch version
from Maven metadata, then written to `backend/.env` as an exact runtime version.
The Paimon adapter line is always derived from Flink, for example `2.2.1` -> `2.2`.
The Flink CDC Maven version must carry the same line suffix (`3.6.0-2.2` for Flink
2.2); setup rejects mixed connector/runtime lines.

The command downloads and validates the Paimon runtime/action/CDC jars, Flink CDC
connectors, Kafka SQL connector, MySQL driver, and the shaded Hadoop runtime jar. It
skips existing files unless `FORCE=1` is provided.

When versions change, the command removes stale jars managed by this script by default
to avoid loading incompatible connector versions together. Custom jars with unrelated
names are preserved. Disable cleanup only for diagnostics:

```bash
make setup-flink-paimon CLEAN_STALE=0
```

Place your own extension jars under `custom/`:

```text
custom-lib/custom/company-udf.jar
custom-lib/custom/experimental/my-connector.jar
```

The built-in Standalone public JAR baseline contains the Paimon runtime, shaded Hadoop
support, and every JAR explicitly placed under `custom/` by an administrator. The S3
filesystem plugin is enabled separately from Flink's `opt/` directory. CDC connectors,
Kafka, database drivers, Paimon Action, and Paimon CDC are not placed on the global
classpath. The setup script does not remove files under `custom/`. Ordinary job
dependencies should instead be registered in Resource Center and selected in the
job's "附加 JAR 依赖": Standalone distributes them with that job, while K8s Application
packages them into the job image.

`paimon-flink-action-*` is a job main JAR and `paimon-flink-cdc-*` is a job-scoped
action dependency. Compose deliberately excludes both from the global Standalone
classpath. The platform Paimon runtime and shaded Hadoop resources already present in
RayFlow's built-in runtime are de-duplicated when a job also declares them.

Verify the locked target matrix by downloading every managed JAR into a temporary
directory and validating each archive:

```bash
make verify-flink-paimon-matrix
```

Do not mount this directory directly over `/opt/flink/lib`; doing so would hide Flink's
built-in runtime libraries.
