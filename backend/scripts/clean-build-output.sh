#!/bin/sh
# Keep target mount points, but never reuse classes/resources from removed sources.
set -eu

backend_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
for module in rayflow-common rayflow-flink-core rayflow-flink-sql-runner rayflow-server; do
    output="$backend_root/$module/target"
    if [ -L "$backend_root/$module" ] || [ -L "$output" ]; then
        echo "Refusing to clean symlinked build directory: $output" >&2
        exit 1
    fi
    if [ -d "$output" ]; then
        find "$output" -mindepth 1 -delete
    fi
done
