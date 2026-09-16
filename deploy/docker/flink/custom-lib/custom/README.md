# Legacy dependency directory

New deployments install published dependencies from S3 and do not mount this directory.
Use Resource Center → Flink JAR → Dependency Management.
Keep existing files while an older running container still mounts them; do not delete live dependencies.
