#!/usr/bin/env bash
# Cheap smoke checks of a built release image, run by release-preflight.yml
# (and by hand: `scripts/smoke-image.sh core checkstack:local`).
#
#   core <image>       boot the app against a throwaway Postgres and wait for
#                      /.checkstack/ready (migrations ran, plugins loaded)
#   satellite <image>  start the satellite with no config: it must load and
#                      refuse with its "CHECKSTACK_CORE_URL ... required" error
#                      (proves the entrypoint and the bun bundle start)
#   ping <image>       run the system `ping` the ping health check spawns, also
#                      as in deploy/k8s (all capabilities dropped)
#   chromium <image>   launch the image's Chromium headless on about:blank and
#                      print the installed version (-browser images only)
set -euo pipefail

kind="${1:?usage: smoke-image.sh core|satellite|ping|chromium <image>}"
image="${2:?usage: smoke-image.sh core|satellite|ping|chromium <image>}"
suffix="$$-${RANDOM}"
pg="smoke-pg-${suffix}"
app="smoke-app-${suffix}"

cleanup() {
  docker rm -fv "${app}" "${pg}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

case "${kind}" in
  core)
    # Postgres is published on a host port and the app reaches it through
    # host.docker.internal (as the browser image e2e does): the image's own
    # network setup does not resolve a user-defined network's container names.
    # On Linux the app reaches the host through the docker bridge gateway, which
    # cannot see a port published on 127.0.0.1 (Docker Desktop can), so publish
    # on every interface there. CI runners are throwaway; macOS keeps loopback.
    pg_bind="127.0.0.1"
    if [ "$(uname -s)" = "Linux" ]; then pg_bind="0.0.0.0"; fi
    docker run -d --name "${pg}" -p "${pg_bind}::5432" \
      -e POSTGRES_USER=checkstack -e POSTGRES_PASSWORD=checkstack -e POSTGRES_DB=checkstack \
      postgres:16-alpine >/dev/null
    pg_port="$(docker port "${pg}" 5432/tcp | head -1 | sed 's/.*://')"
    for _ in $(seq 1 60); do
      docker exec "${pg}" pg_isready -U checkstack >/dev/null 2>&1 && break
      sleep 1
    done
    # Deterministic, NON-SECRET values: the backend only needs some key.
    docker run -d --name "${app}" --add-host host.docker.internal:host-gateway -p 127.0.0.1::3000 \
      -e "DATABASE_URL=postgresql://checkstack:checkstack@host.docker.internal:${pg_port}/checkstack" \
      -e "BASE_URL=http://localhost:3000" \
      -e "ENCRYPTION_MASTER_KEY=$(printf 'ab%.0s' $(seq 1 32))" \
      -e "BETTER_AUTH_SECRET=release-preflight-smoke-secret-0123456789" \
      "${image}" >/dev/null
    port="$(docker port "${app}" 3000/tcp | head -1 | sed 's/.*://')"
    for _ in $(seq 1 120); do
      if curl -fsS "http://127.0.0.1:${port}/.checkstack/ready" >/dev/null 2>&1; then
        echo "OK: ${image} reports ready on /.checkstack/ready"
        exit 0
      fi
      if [ "$(docker inspect -f '{{.State.Running}}' "${app}")" != "true" ]; then break; fi
      sleep 2
    done
    echo "::error::${image} never became ready"
    docker logs --tail 80 "${app}" || true
    exit 1
    ;;
  satellite)
    set +e
    output="$(docker run --rm "${image}" 2>&1)"
    code=$?
    set -e
    if [ "${code}" -ne 0 ] && grep -q "CHECKSTACK_CORE_URL environment variable is required" <<<"${output}"; then
      echo "OK: ${image} starts and asks for its configuration"
      exit 0
    fi
    echo "::error::${image} did not start as a satellite (exit ${code})"
    echo "${output}" | tail -40
    exit 1
    ;;
  ping)
    for restrictions in "" "--cap-drop=ALL --security-opt=no-new-privileges"; do
      # shellcheck disable=SC2086 # a list of options, split on purpose
      output="$(docker run --rm ${restrictions} --entrypoint ping "${image}" -c 1 -W 5 127.0.0.1 2>&1)" || {
        echo "::error::ping does not work in ${image} (docker run ${restrictions})"
        echo "${output}" | tail -20
        exit 1
      }
    done
    echo "OK: ${image} can ping"
    ;;
  chromium)
    version="$(docker run --rm --entrypoint cat "${image}" /etc/checkstack/chromium-version)"
    # --no-sandbox only for this smoke: the image's default seccomp profile does
    # not allow Chromium's own sandbox; the e2e lanes run it sandboxed.
    dom="$(docker run --rm -e HOME=/tmp --entrypoint chromium "${image}" --headless=new --no-sandbox \
      --user-data-dir=/tmp/smoke-profile --disable-gpu --disable-dev-shm-usage --dump-dom about:blank 2>&1)" || {
      echo "::error::Chromium ${version} in ${image} does not launch"
      echo "${dom}" | tail -40
      exit 1
    }
    grep -qi "<html" <<<"${dom}" || { echo "::error::Chromium ${version} printed no DOM"; echo "${dom}" | tail -20; exit 1; }
    echo "OK: ${image} launches Chromium ${version}"
    echo "chromium=${version}" >> "${GITHUB_OUTPUT:-/dev/null}"
    ;;
  *)
    echo "unknown kind ${kind}" >&2
    exit 2
    ;;
esac
