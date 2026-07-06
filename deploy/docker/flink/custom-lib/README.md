# Flink custom libraries

Put local Flink extension JARs in this directory for the built-in Docker Flink runtime.

`docker-compose.dev.yml` and `deploy/docker-compose.yml` mount this directory to
`/opt/rayflow/flink-lib` and copy `*.jar` files into `/opt/flink/lib` before starting
JobManager, TaskManager, and SQL Gateway.

The `paimon-batch-word-count-demo` seed job targets Flink 2.2 and expects the Paimon
bundled JAR, for example `paimon-flink-2.2-1.4.2.jar`, to be present here. Keep any
required Hadoop/S3 filesystem JARs available to the Flink runtime as well.

Do not mount this directory directly over `/opt/flink/lib`; doing so would hide Flink's
built-in runtime libraries.
