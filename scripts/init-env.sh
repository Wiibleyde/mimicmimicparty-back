#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
[[ -f .env ]] || cp .env.example .env

generate_if_empty() {
  local name=$1 value=$2
  grep -Eq "^$name=[^[:space:]]" .env && return
  if grep -q "^$name=" .env; then
    sed -i "s|^$name=.*|$name=$value|" .env
  else
    echo "$name=$value" >>.env
  fi
  echo "$name généré dans .env"
}

generate_if_empty GARAGE_RPC_SECRET "$(openssl rand -hex 32)"
# Format imposé par `garage key import` : "GK" suivi de 24 caractères hexadécimaux.
generate_if_empty S3_ACCESS_KEY_ID "GK$(openssl rand -hex 12)"
generate_if_empty S3_SECRET_ACCESS_KEY "$(openssl rand -hex 32)"
