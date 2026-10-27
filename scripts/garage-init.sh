#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
set -a
source .env
set +a

if [[ -z "${S3_ACCESS_KEY_ID:-}" || -z "${S3_SECRET_ACCESS_KEY:-}" ]]; then
  echo "Clé S3 absente du .env, lancer d'abord : ./scripts/init-env.sh" >&2
  exit 1
fi

garage() { docker compose exec -T garage /garage "$@"; }

ready=false
for _ in $(seq 30); do
  if status=$(garage status 2>/dev/null); then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo "Garage ne répond pas, lancer d'abord : docker compose up -d garage" >&2
  exit 1
fi

if grep -q "NO ROLE ASSIGNED" <<<"$status"; then
  node_id=$(garage node id -q | cut -d@ -f1)
  version=$(garage layout show | sed -n 's/^Current cluster layout version: //p')
  garage layout assign -z dc1 -c 1G "$node_id"
  garage layout apply --version $((version + 1))
fi

garage bucket info "$S3_BUCKET" >/dev/null 2>&1 || garage bucket create "$S3_BUCKET"
garage key info "$S3_ACCESS_KEY_ID" >/dev/null 2>&1 \
  || garage key import --yes -n mimic-back "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY"
garage bucket allow --read --write "$S3_BUCKET" --key "$S3_ACCESS_KEY_ID"
