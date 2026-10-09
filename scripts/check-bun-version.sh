#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

expected=$(tr -d '[:space:]' < .bun-version)
status=0

for dockerfile in Dockerfile*; do
  while read -r image; do
    if [[ "$image" != "$expected" ]]; then
      echo "$dockerfile utilise oven/bun:$image, .bun-version vaut $expected" >&2
      status=1
    fi
  done < <(sed -n 's/^FROM oven\/bun:\([0-9.]*\).*/\1/p' "$dockerfile")
done

if [[ "$status" -ne 0 ]]; then
  echo "Aligner les versions : la CI installe celle de .bun-version." >&2
fi
exit "$status"
