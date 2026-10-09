#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
set -a
source .env
set +a

garage() { docker compose exec -T garage /garage "$@"; }

if garage status | grep -q "NO ROLE ASSIGNED"; then
  node_id=$(garage node id -q | cut -d@ -f1)
  garage layout assign -z dc1 -c 1G "$node_id"
  garage layout apply --version 1
fi

garage bucket info "$S3_BUCKET" >/dev/null 2>&1 || garage bucket create "$S3_BUCKET"
garage key info "$S3_ACCESS_KEY_ID" >/dev/null 2>&1 \
  || garage key import --yes -n mimic-back "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY"
garage bucket allow --read --write "$S3_BUCKET" --key "$S3_ACCESS_KEY_ID"
