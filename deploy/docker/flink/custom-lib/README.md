# Flink custom libraries

Put managed and custom Flink extension JAR sources in this directory. The backend
uses `rayflow/` to register system artifacts. The built-in Flink Compose service
mounts this directory at `/opt/rayflow/flink-lib` and creates the runtime classpath
view at `/opt/flink/lib/rayflow` inside the container.

Directory layout:

```text
custom-lib/
  rayflow/      RayFlow-managed system JAR sources. `make setup-flink-paimon` owns this tree.
  custom/       Administrator-provided global jars. This tree is never cleaned by setup.
```

Use the project command to prepare the default local runtime dependencies:

```bash
make setup-flink-paimon
```

Downloaded JARs are local build inputs and are not committed to Git. Compose startup
ensures the manifest dependencies exist automatically; this command can prefetch them.

Validate the Standalone runtime-managed dependency source:

```bash
make prepare-flink-runtime
```

The runtime classpath view is derived from `rayflow/` and `custom/`.
`paimon-s3-*` is included so Paimon catalog-level S3 options can resolve Paimon's
own S3 FileIO. `paimon-flink-action-*` is also included so SQL `CALL` and Paimon
Action entry points can resolve it from the Standalone global classpath.

For external Standalone, copy runtime-level JARs to `<FLINK_HOME>/lib/rayflow`
on the SQL Gateway (when separately deployed), JobManager, and every TaskManager node:

```bash
rsync -av --delete \
  deploy/docker/flink/custom-lib/rayflow/ \
  root@<host>:/opt/flink/lib/rayflow/

rsync -av \
  deploy/docker/flink/custom-lib/custom/ \
  root@<host>:/opt/flink/lib/rayflow/
```

The S3 plugin is not part of that directory: enable the matching JAR from each
target Flink distribution's own `opt/` directory with a symlink:

```bash
FLINK_HOME=/opt/flink
S3_JAR="$(find "$FLINK_HOME/opt" -maxdepth 1 -name 'flink-s3-fs-hadoop-*.jar' | sort | head -n 1)"
test -n "$S3_JAR"
rm -rf "$FLINK_HOME/plugins/s3-fs-hadoop"
mkdir -p "$FLINK_HOME/plugins/s3-fs-hadoop"
ln -s "$S3_JAR" "$FLINK_HOME/plugins/s3-fs-hadoop/$(basename "$S3_JAR")"
```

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

The command downloads and validates the Paimon runtime/S3/action/CDC jars, Flink
CDC connectors, Kafka SQL connector, MySQL driver, and the shaded Hadoop runtime
jar. It skips existing files unless `FORCE=1` is provided.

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

The Standalone runtime-managed classpath contains the default Paimon, Paimon S3,
Paimon Action, Paimon CDC, Flink CDC, Kafka, MySQL driver, shaded Hadoop, and
administrator-provided `custom/` jars. Runtime managed Standalone uses Flink's
global classpath, so Flink Lib style default dependencies are placed under
`<FLINK_HOME>/lib/rayflow`; job main jars such as Paimon Action remain
job-managed. The Flink S3 filesystem plugin is enabled separately from Flink's
`opt` directory. Additional UDFs, business SDKs, or connectors outside this
default set should be registered in Resource Center and selected in the job's
"附加 JAR 依赖". K8s Application packages selected dependencies into the job image.

`paimon-flink-action-*` is globally available in runtime-managed Standalone. When
running it as a JAR job, still select it as the job main JAR in Resource Center.

Verify the locked target matrix by downloading every managed JAR into a temporary
directory and validating each archive:

```bash
make verify-flink-paimon-matrix
```

Do not mount this directory directly over `/opt/flink/lib`; doing so would hide Flink's
built-in runtime libraries.
