---
title: Docker Compose
description: Run Checkstack and a Postgres database together with a single compose file. Recommended for single-host self-hosting.
---

Docker Compose is the most common way to run Checkstack on a single host. One file describes both the application and its Postgres database, with persistent volumes, environment variables, and health checks already wired together. This page walks through a complete, runnable setup including an optional satellite.

> [!NOTE]
> If you already have a managed Postgres and only need the Checkstack container, the [Docker](/checkstack/user-guide/installation/docker/) page is shorter and more direct.

## Prerequisites

- Docker Engine 24+ with the Compose plugin (`docker compose`, not the legacy `docker-compose`).
- A host with at least 2 CPU cores and 2 GB of RAM available for the stack.
- A port you can bind to on the host (3000 by default).
- The ability to generate secure random strings (`openssl` or Node.js).

## The compose file

Save this as `docker-compose.yml` somewhere on the host. It runs Checkstack, a Postgres 16 database, and shows the optional satellite block commented out.

```yaml
name: checkstack

services:
  checkstack:
    image: ghcr.io/enyineer/checkstack:<version>
    restart: unless-stopped
    env_file: .env
    ports:
      - "3000:3000"
    environment:
      DATABASE_URL: postgresql://${POSTGRES_USER:-checkstack}:${POSTGRES_PASSWORD:-checkstack}@postgres:5432/${POSTGRES_DB:-checkstack}
    # Required by the fail-closed script sandbox (see "Script sandbox" below).
    security_opt:
      - seccomp=./checkstack-userns.json
      - systempaths=unconfined
      - apparmor=unconfined
    depends_on:
      postgres:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "wget", "--no-verbose", "--tries=1", "--spider", "http://localhost:3000/.checkstack/ready"]
      interval: 30s
      timeout: 10s
      start_period: 60s
      retries: 3

  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    env_file: .env
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER:-checkstack}"]
      interval: 5s
      timeout: 5s
      retries: 5

  # Optional: Satellite agent for remote health check execution.
  # See https://enyineer.github.io/checkstack/user-guide/concepts/satellites/
  #
  # satellite:
  #   image: ghcr.io/enyineer/checkstack-satellite:<version>
  #   restart: unless-stopped
  #   security_opt:
  #     - seccomp=./checkstack-userns.json
  #     - systempaths=unconfined
  #     - apparmor=unconfined
  #   environment:
  #     CHECKSTACK_CORE_URL: http://checkstack:3000
  #     CHECKSTACK_SATELLITE_CLIENT_ID: ${SATELLITE_CLIENT_ID}
  #     CHECKSTACK_SATELLITE_TOKEN: ${SATELLITE_TOKEN}
  #   depends_on:
  #     checkstack:
  #       condition: service_started

volumes:
  postgres_data:
```

A few things worth noting:

- **Pinned image tag.** Replace `<version>` with the exact release you want to run (see [GitHub releases](https://github.com/enyineer/checkstack/releases)). Pinning is the recommended pattern; see [Upgrading](/checkstack/user-guide/installation/upgrading/) for the rationale.
- **`restart: unless-stopped`.** The container restarts after host reboots and after crashes, but not after you manually `docker compose stop`.
- **Postgres has a healthcheck.** `depends_on` with `service_healthy` waits for Postgres to be ready before starting Checkstack.
- **The Checkstack healthcheck probes `/.checkstack/ready`.** This is the readiness probe and returns 200 only when plugins have finished loading. See [Health probes](/checkstack/user-guide/reference/health-probes/).
- **A single named volume** (`postgres_data`) holds your database. Back this up.
- **`security_opt` enables the script sandbox.** Without it Checkstack refuses every script and shell health check. See the next section.

## Script sandbox

Script and shell health checks and the script automation actions run in a sandbox that is fail-closed by default: when the runtime does not allow it, Checkstack refuses the run instead of running the script unconfined. The three `security_opt` lines allow it:

- `seccomp=./checkstack-userns.json` is the bundled tuned seccomp profile. Docker's default profile blocks the unprivileged user-namespace calls the sandbox needs; this one permits them and still blocks the dangerous set (kernel modules, `reboot`, `kexec`, `ptrace`, ...).
- `systempaths=unconfined` unmasks `/proc` so the sandbox can mount a fresh `/proc` for the script. The script never sees the host `/proc`.
- `apparmor=unconfined` lets the sandbox mount inside its own namespace. On a host with AppArmor (Ubuntu, Debian), Docker's default profile denies that. It changes nothing on other hosts. On Ubuntu 23.10 and later the host also blocks unprivileged user namespaces: allow them with `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` (put it in `/etc/sysctl.d/` to keep it after a restart).

Docker reads the profile from the host, relative to the compose file. Download it next to `docker-compose.yml`, from the same release as your image:

```bash
curl -fsSLo checkstack-userns.json \
  https://raw.githubusercontent.com/enyineer/checkstack/main/deploy/seccomp/checkstack-userns.json
```

The satellite image bundles the same file: `docker run --rm ghcr.io/enyineer/checkstack-satellite:<version> print-seccomp > checkstack-userns.json` works offline.

> [!NOTE]
> A non-empty network allow list for scripts (**Settings > Platform > Script packages > Script safety**) is plumbed with `slirp4netns`, which needs the TUN device. Add it to the service when you allow script egress:
>
> ```yaml partial
>     devices:
>       - /dev/net/tun
> ```
>
> The default policy denies all script egress and does not need it.

If you cannot ship the profile file, use `seccomp=unconfined` instead (scripts stay non-root and namespaced, with a looser syscall filter). If your platform allows neither line, choose **Run the script anyway** (`degrade`) for **If a protection is not available** in **Settings > Platform > Script packages > Script safety**; scripts then run with only a timeout and output limits, which is not a security boundary. See [Script sandbox](/checkstack/developer-guide/security/script-sandbox/) for the full model.

## Browser checks

To run Browser checks on the server, change the `image:` line to the browser variant. The settings, ports and volumes stay the same, and the container also needs `/dev/net/tun`:

```yaml
services:
  checkstack:
    image: ghcr.io/enyineer/checkstack-browser:<version>
    devices:
      - /dev/net/tun
```

For the full container settings see [Run browser checks](/checkstack/user-guide/guides/run-browser-checks/#container-settings), and for all four images see [Container images](/checkstack/user-guide/installation/images/). A satellite that should run Browser checks uses `checkstack-satellite-browser` the same way.

## The `.env` file

Create a `.env` file next to `docker-compose.yml`. The values below combine Postgres credentials with Checkstack's required environment variables.

```env
# --- Postgres ---
POSTGRES_USER=checkstack
POSTGRES_PASSWORD=replace-me-with-a-strong-password
POSTGRES_DB=checkstack

# --- Checkstack ---
# 64 hex characters (32 bytes). Generate with: openssl rand -hex 32
ENCRYPTION_MASTER_KEY=replace-me-64-hex-chars

# At least 32 characters. Generate with: openssl rand -base64 32
BETTER_AUTH_SECRET=replace-me-32-plus-chars

# Must match exactly how you reach Checkstack in the browser.
# Example LAN host: http://192.168.1.50:3000
# Example domain:   https://status.example.com
BASE_URL=http://localhost:3000
```

> [!IMPORTANT]
> `BASE_URL` is the most common gotcha. It must match the URL you actually type in the browser, including protocol, host, and port. A mismatch causes the frontend to silently fail to reach the backend and the onboarding screen to look broken. See [First-run setup](/checkstack/user-guide/installation/first-run-setup/).

Generate the secrets and write them in one shot:

```bash
cat > .env << EOF
POSTGRES_USER=checkstack
POSTGRES_PASSWORD=$(openssl rand -hex 24)
POSTGRES_DB=checkstack
ENCRYPTION_MASTER_KEY=$(openssl rand -hex 32)
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
BASE_URL=http://localhost:3000
EOF
```

> [!NOTE]
> `POSTGRES_PASSWORD` is generated with `rand -hex` rather than `rand -base64` on purpose: `docker-compose.yml` interpolates the value into a `postgresql://` connection string, and base64 output can contain `+`, `/`, and `=`, which break URI parsing and crash the first migration run. Hex output (`0-9a-f`) is URL-safe and carries the same entropy (24 bytes = 192 bits).

> [!CAUTION]
> Do not commit `.env` to version control. Add it to `.gitignore`. Losing `ENCRYPTION_MASTER_KEY` makes every encrypted secret in the database unrecoverable.

## Start the stack

```bash
docker compose up -d
```

On first start, Checkstack performs its database migrations and registers all built-in plugins. Watch the logs while it boots:

```bash
docker compose logs -f checkstack
```

When you see `listening on http://0.0.0.0:3000` and `core init complete`, open the URL you set as `BASE_URL` in a browser. You will land on the onboarding screen that creates the first admin user. See [First-run setup](/checkstack/user-guide/installation/first-run-setup/) for what happens next.

## Day-2 operations

### Check container health

```bash
docker compose ps
```

`STATUS` should report `healthy` for both services. If `checkstack` shows `unhealthy`, hit the readiness endpoint to see which probe is failing:

```bash
curl http://localhost:3000/.checkstack/ready
```

### Tail logs

```bash
docker compose logs -f checkstack
docker compose logs -f postgres
```

### Restart after a config change

```bash
docker compose up -d --force-recreate
```

Use this whenever you change `.env` or `docker-compose.yml`. Compose otherwise leaves running containers alone.

### Stop and start

```bash
docker compose stop      # stops without removing
docker compose start     # starts existing containers
docker compose down      # stops AND removes containers (volumes survive)
```

> [!WARNING]
> `docker compose down -v` also removes the `postgres_data` volume. That destroys your entire database. Only run it if you really want a clean slate.

## Backups

Snapshot Postgres on whatever schedule your data sensitivity demands. A simple cron-friendly recipe:

```bash
docker compose exec -T postgres \
  pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" \
  | gzip > checkstack-$(date +%F).sql.gz
```

Store the dump and your `.env` somewhere safe. You need both to restore: the dump rebuilds the data; `ENCRYPTION_MASTER_KEY` is required to decrypt the secrets inside it.

## Adding a satellite later

The compose file ships with a commented `satellite:` block. To use it:

1. Create a satellite record in the Checkstack UI (**Settings > Platform > Satellites**, then **New satellite**). Copy the client ID and token shown after creation.
2. Add the values to your `.env`:
   ```env
   SATELLITE_CLIENT_ID=<uuid-from-ui>
   SATELLITE_TOKEN=<one-time-token-from-ui>
   ```
3. Uncomment the `satellite:` service in `docker-compose.yml`. It keeps the same `security_opt` lines as the core, because a satellite runs script checks in the same sandbox.
4. `docker compose up -d` again.

For more on what satellites do and when to use them, see [Satellites](/checkstack/user-guide/concepts/satellites/) and [Connect a satellite](/checkstack/user-guide/guides/connect-a-satellite/).

## Reverse proxy notes

For production you will typically front Checkstack with a reverse proxy that terminates TLS. A minimal Caddy config:

```text
status.example.com {
  reverse_proxy checkstack:3000
}
```

Three things to keep in mind:

- Set `BASE_URL=https://status.example.com` (the public URL), not the internal Docker hostname.
- The proxy must allow long-lived WebSocket connections; Checkstack uses them for realtime signals.
- If you plan to serve [status pages on custom domains](/checkstack/user-guide/guides/serve-a-status-page-on-a-custom-domain/), the proxy must **preserve the original `Host` header or set `X-Forwarded-Host`** to it. Caddy's `reverse_proxy` does this by default; a hand-rolled nginx `proxy_pass` does not (`proxy_set_header Host $host;`). Without it, a custom domain resolves to the internal upstream name and serves the admin app instead of the status page.

For Nginx / Traefik examples and TLS handling, see [Installation troubleshooting](/checkstack/user-guide/troubleshooting/).

## Where to go next

- [First-run setup](/checkstack/user-guide/installation/first-run-setup/) walks through the onboarding flow once the stack is up.
- [Configuration reference](/checkstack/user-guide/reference/) lists every supported environment variable.
- [Upgrading](/checkstack/user-guide/installation/upgrading/) covers safe upgrade paths and the versioning policy.
