#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

expected=$(tr -d '[:space:]' < .bun-version)
image=$(sed -n 's/^FROM oven\/bun:\([^ ]*\).*/\1/p' Dockerfile.dev)

if [[ "$image" != "$expected" ]]; then
  echo "Dockerfile.dev utilise oven/bun:$image, .bun-version vaut $expected" >&2
  echo "Aligner les deux : la CI installe la version de .bun-version." >&2
  exit 1
fi
