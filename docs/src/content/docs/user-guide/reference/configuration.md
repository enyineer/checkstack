---
title: "Configuration reference"
description: "Every environment variable Checkstack reads at boot, grouped by purpose, with type, default, and what changes when you set it."
---

Checkstack is configured almost entirely through environment variables. The platform reads them once at process start (or on the first request that touches them) and there is no runtime reload. To change a value, restart the container.

This page is the authoritative list. If you are just looking for the minimum required to boot, see [Run Checkstack with Docker](/checkstack/user-guide/installation/docker/) and come back here when you need detail.

> [!NOTE]
> All variables are read with `process.env`. They must be set on the **backend** container. Frontend assets are served by the backend, so there are no separate frontend env vars to set at deploy time.

## Core

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `BASE_URL` | yes | none | The exact public URL operators type into the browser to reach Checkstack (e.g. `http://192.168.1.10:3000`, `https://status.example.com`). Used for CORS, OAuth redirects, SAML reply URLs, OpenAPI server URL, notification links, and the runtime config endpoint at `/api/config`. Must match the address you actually use; a mismatch silently breaks SSO redirects and shows a blank UI. |
| `NODE_ENV` | no | `development` | Set to `production` for JSON-formatted logs and to disable the dev log files under `.dev/logs/`. Also blocks `CHECKSTACK_DEV_AUTH=true` (it throws on boot when set in production). |
| `CHECKSTACK_FRONTEND_DIST` | no (set by Docker image) | unset | Absolute path to the built frontend `dist/` directory. The official Docker image sets it to `/app/core/frontend/dist`. If you run the backend without static assets, leave this unset and serve the frontend separately. |
| `INTERNAL_URL` | no | `http://localhost:3000` | URL used for backend-to-backend RPC inside the cluster. Set this to a cluster-internal address (e.g. a Kubernetes service name like `http://checkstack-svc:3000`) when running multiple replicas so internal traffic skips the external load balancer. |
| `CHECKSTACK_RUNTIME_PLUGINS_DIR` | no | `runtime_plugins/` under the backend's working directory | Where runtime-installed plugins are unpacked. The folder is a cache: the backend rebuilds it from the database (`plugin_artifacts`) on boot, so a persistent volume only speeds up the first boot. A relative path is resolved against the working directory. |
| `CHECKSTACK_DATA_DIR` | no (set by Docker image) | `.data/` under the backend's working directory | Root of the backend's on-disk data, such as the script-package store (`<dir>/script-packages`) and the default folder of the local-folder storage adapter (`<dir>/storage`). The official core and satellite images set it to `/app/data`. On a satellite it holds the script packages synced from the core. It is rebuilt from the database when empty. |

## Shutdown

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `CHECKSTACK_SHUTDOWN_TIMEOUT_MS` | no | `25000` | Global budget for a graceful shutdown on `SIGTERM`/`SIGINT`. When it elapses the process exits with code `1`. Keep it below your orchestrator's grace period (Kubernetes defaults to 30 seconds). |
| `CHECKSTACK_SHUTDOWN_READINESS_DELAY_MS` | no | `0` | Pause after readiness flips to `503` and before the listener closes, so load balancers stop routing to the pod first. Counts against the global budget. |

See [Health probes](/checkstack/user-guide/reference/health-probes/#graceful-shutdown) for the full shutdown sequence.

## Database

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `DATABASE_URL` | yes | none | PostgreSQL connection string used by every backend package (`postgresql://user:pass@host:5432/db`). All plugin schemas live in this one database; per-plugin tables are isolated via PostgreSQL schemas (`plugin_<id>`). No extensions are required, and the server may use any time zone: Checkstack sets UTC on its own connections. Postgres 16 is the version shipped in the reference compose file. |

> [!IMPORTANT]
> Checkstack does not support SQLite. The platform relies on Postgres-specific features (JSONB, schema namespacing, `LISTEN`/`NOTIFY` style queueing via plugins). Any reachable Postgres 14+ instance works; managed services like Neon or Supabase are fine.

## Authentication

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `BETTER_AUTH_SECRET` | yes | none | Signs session cookies and OAuth state. Must be at least 32 characters. Used by `core/auth-backend` and the SAML plugin. Treat this like a JWT signing key: rotating it logs every user out. |
| `PUBLIC_URL` | no (SAML only) | falls back to `BASE_URL` | Optional override the SAML plugin uses to build identity-provider callback URLs. Only set this if the public URL exposed to your IdP differs from `BASE_URL` (rare). |
| `CHECKSTACK_TRUSTED_PROXY_HOPS` | no | unset | Number of reverse proxies in front of Checkstack. When set to a positive integer, the client IP for rate limiting and session records is the N-th `X-Forwarded-For` entry from the right instead of the client-supplied first entry. Unset uses that first entry, or the address of the connection without a proxy, and logs a warning in production. See [Client IP behind reverse proxies](/checkstack/user-guide/reference/authentication-strategies/#client-ip-behind-reverse-proxies). |

For the strategy-by-strategy walkthrough (credential, GitHub OAuth, SAML, LDAP, group mapping) see [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/).

## Encryption

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `ENCRYPTION_MASTER_KEY` | yes | none | 64-character hex string (32 bytes) used as the AES-256-GCM key for every secret stored in the database: OAuth client secrets, integration API tokens, satellite tokens, etc. Without it, the platform refuses to boot any feature that stores a secret. See [Secret encryption](/checkstack/user-guide/reference/secret-encryption/) for generation and rotation details. |

## Logging

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `LOG_LEVEL` | no | `info` | Winston log level. One of `error`, `warn`, `info`, `debug`. Setting `debug` is verbose but useful when diagnosing plugin installs or late jobs. |
| `DEBUG` | no | unset | Only honored by the satellite agent. Any non-empty value enables `[satellite:debug]` lines on stdout. |

## Plugin development

These variables only apply when you are developing a plugin locally; never set them in production.

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `CHECKSTACK_DEV_PLUGIN_PATH` | no | unset | Absolute path to a plugin directory whose default export is a `BackendPlugin`. Setting this skips filesystem discovery and loads that plugin and the ones in `CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS`. Used by the dev server (`bunx @checkstack/dev-server@latest`, or the `checkstack-dev` bin). |
| `CHECKSTACK_DEV_EXTRA_PLUGIN_PATHS` | no | unset | JSON array of additional plugin module paths to co-load alongside the one under `CHECKSTACK_DEV_PLUGIN_PATH`. The dev server sets it to the core platform plus the plugins your plugin builds on. |
| `CHECKSTACK_DEV_AUTH` | no | `false` | When `true`, registers the dev auth service: no login, and the default persona (`admin`) is granted every access rule. Other personas are real seeded users authorized by the production auth path. Strictly refused when `NODE_ENV=production` (the process throws at boot). Useful for testing plugins without going through a login flow. |
| `CHECKSTACK_DEV_PERSONA` | no | `admin` | With `CHECKSTACK_DEV_AUTH=true`, the persona requests run as unless the `checkstack_dev_persona` cookie says otherwise: `admin`, `editor`, `viewer` or `guest`. Set by `checkstack-dev --as`. |

> [!WARNING]
> `CHECKSTACK_DEV_AUTH=true` disables every access guard in the platform. Never set it on an exposed instance.

## Health checks

These variables tune how health-check strategies run. They apply to the core backend and, for checks assigned to satellites, to the satellite process as well.

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `CHECKSTACK_CONTAINER_SOCKET_ALLOWLIST` | no | unset | Comma-separated absolute unix-socket paths the Container strategy may connect to (a `unix://` prefix is accepted). When set, a check whose endpoint is any other unix socket fails before connecting; `http(s)://` endpoints are unaffected. Unset keeps the previous behavior (any socket path). See [Monitor containers](/checkstack/user-guide/guides/monitor-containers/#restricting-which-unix-sockets-checks-may-use). |
| `CHECKSTACK_KUBERNETES_IN_CLUSTER` | no | unset | Set to `true` to let Kubernetes health checks authenticate with Checkstack's own pod service account. Off by default because any check editor would then act with that account. See [Kubernetes health checks](/checkstack/user-guide/reference/kubernetes-health-checks/#checkstacks-own-service-account-operator-opt-in). |

## Usage reports

These variables control the opt-in, anonymous [usage reporting](/checkstack/user-guide/reference/usage-reporting/). When one fixes the level, administrators are not asked and the settings page says "Set by your server administrator.".

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `CHECKSTACK_USAGE_REPORTING` | no | unset | Fixes the level: `off`, `basic`, `usage` or `errors`. Unset leaves the choice to an administrator (Settings > About this installation, tab Usage reports). An unrecognized value is ignored with a warning. |
| `DO_NOT_TRACK` | no | unset | `1`, `true`, `yes` or `on` forces usage reporting `off` and wins over `CHECKSTACK_USAGE_REPORTING`. |
| `CHECKSTACK_USAGE_REPORTING_ENDPOINT` | no | `https://usage.checkstack.dev/v1/report` | URL reports are POSTed to (`http` or `https`). For tests and staging. |

## Satellite agent

The satellite is a separate process. These variables apply to the satellite container only, not to the core backend.

| Variable | Required | Default | What it does |
|----------|----------|---------|--------------|
| `CHECKSTACK_CORE_URL` | yes | none | URL of the Checkstack core the satellite connects to. Reachable from wherever the satellite runs. |
| `CHECKSTACK_SATELLITE_CLIENT_ID` | yes | none | Stable id you assign in the Satellite registration UI. Identifies this satellite to the core. |
| `CHECKSTACK_SATELLITE_TOKEN` | yes | none | Bearer token issued by the core when the satellite was registered. Treat as a credential. |
| `DEBUG` | no | unset | Enables verbose satellite logs. |

## Docker Compose helpers

The reference `docker-compose.yml` adds a few Postgres-side variables for convenience. They are read by the Postgres image, not by Checkstack itself.

| Variable | Default in compose | What it does |
|----------|--------------------|--------------|
| `POSTGRES_USER` | `checkstack` | DB user the Postgres container creates on first boot. Plugged into `DATABASE_URL`. |
| `POSTGRES_PASSWORD` | `checkstack` | Password for the above user. Change this for any non-throwaway install. |
| `POSTGRES_DB` | `checkstack` | Database name created on first boot. |

## Example `.env`

A complete `.env` for a single-host production install looks like this:

```env
# Core
BASE_URL=https://status.example.com
NODE_ENV=production
LOG_LEVEL=info

# Database
POSTGRES_USER=checkstack
POSTGRES_PASSWORD=replace-me
POSTGRES_DB=checkstack

# Auth
BETTER_AUTH_SECRET=replace-with-32-plus-char-random-string

# Encryption
ENCRYPTION_MASTER_KEY=replace-with-64-hex-chars
```

For multi-replica deployments, add:

```env
INTERNAL_URL=http://checkstack-svc:3000
```

## Where to go next

- [Run Checkstack with Docker](/checkstack/user-guide/installation/docker/) for the install flow that feeds these variables.
- [Secret encryption](/checkstack/user-guide/reference/secret-encryption/) for generating and rotating `ENCRYPTION_MASTER_KEY`.
- [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/) for the strategy-side configuration you set from the UI on top of the env vars above.
- [Installation troubleshooting](/checkstack/user-guide/troubleshooting/installation/) when boot fails or environment values look wrong.
