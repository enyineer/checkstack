#!/usr/bin/env bash
# Pull a compose stack's images with retries before `docker compose up`.
# Registries (ghcr.io, Docker Hub) time out now and then on CI runners; one
# slow request used to fail the whole integration job before any test ran.
# Usage: scripts/compose-pull-retry.sh <compose args...>   e.g.
#   scripts/compose-pull-retry.sh -f docker-compose-it.yml --profile kubernetes k3s
# Everything after the compose file/profile flags is passed to `pull` as service names.
set -euo pipefail

attempts="${COMPOSE_PULL_ATTEMPTS:-4}"
compose_args=()
services=()
while [ $# -gt 0 ]; do
  case "$1" in
    -f|--file|--profile|-p|--project-name) compose_args+=("$1" "$2"); shift 2 ;;
    *) services+=("$1"); shift ;;
  esac
done

for attempt in $(seq 1 "${attempts}"); do
  # --ignore-buildable: locally built services have no image to pull.
  if docker compose "${compose_args[@]}" pull --ignore-buildable --quiet ${services[@]+"${services[@]}"}; then
    exit 0
  fi
  if [ "${attempt}" -lt "${attempts}" ]; then
    delay=$((attempt * 15))
    echo "::warning::image pull failed (attempt ${attempt}/${attempts}); retrying in ${delay}s"
    sleep "${delay}"
  fi
done
echo "::error::image pull failed after ${attempts} attempts"
exit 1
