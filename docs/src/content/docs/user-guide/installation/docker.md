---
title: "Running Checkstack with Docker"
description: "This guide walks you through deploying Checkstack using Docker."
---

This guide walks you through deploying Checkstack using Docker.

## Prerequisites

- Docker installed and running
- PostgreSQL database (or use a managed service like Supabase, Neon, etc.)

## Required environment variables

Checkstack requires four environment variables to run:

| Variable | Description | Requirements |
|----------|-------------|--------------|
| `DATABASE_URL` | PostgreSQL connection string | Valid Postgres URI |
| `ENCRYPTION_MASTER_KEY` | Encrypts secrets in the database | 64 hex characters (32 bytes) |
| `BETTER_AUTH_SECRET` | Signs session cookies and OAuth states | Minimum 32 characters |
| `BASE_URL` | Exact URL used to access Checkstack in the browser | e.g. `http://192.168.1.123:3000` or `https://status.example.com` |

## Generating secrets

### ENCRYPTION_MASTER_KEY

Generate a secure 32-byte key:

```bash
# Using Node.js
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Using OpenSSL
openssl rand -hex 32
```

This produces a 64-character hexadecimal string (e.g., `a1b2c3d4e5f6...`).

### BETTER_AUTH_SECRET

Generate a secure random string (minimum 32 characters):

```bash
# Using Node.js
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# Using OpenSSL
openssl rand -base64 32
```

## Script sandbox requirements

Script and shell health checks and the script automation actions run inside a sandbox that is fail-closed by default: if the container runtime does not allow it, Checkstack refuses every script run instead of running it unconfined. The image ships every tool the sandbox needs. The runtime must allow three things:

- **A seccomp profile that permits unprivileged user namespaces.** Docker's default profile blocks the `clone`, `unshare`, `mount` and `pivot_root` calls the sandbox uses. Use the bundled tuned profile, which still blocks the dangerous calls (kernel modules, `reboot`, `kexec`, `ptrace`, ...): `--security-opt seccomp=checkstack-userns.json`.
- **An unmasked `/proc`.** Docker masks paths under `/proc`, so the sandbox cannot mount a fresh `/proc` for the script: `--security-opt systempaths=unconfined`. The script still never sees the host `/proc`.
- **Mounts inside the sandbox.** On a host with AppArmor (Ubuntu, Debian), Docker's default AppArmor profile denies them, and every script run fails with `bwrap: Failed to make / slave: Permission denied`: `--security-opt apparmor=unconfined`. It changes nothing on other hosts. On Ubuntu 23.10 and later the host also blocks unprivileged user namespaces: allow them with `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` (put it in `/etc/sysctl.d/` to keep it after a restart).

Docker reads the profile from a file on the host when the container starts. Download it once, from the same release as your image:

```bash
curl -fsSLo checkstack-userns.json \
  https://raw.githubusercontent.com/enyineer/checkstack/main/deploy/seccomp/checkstack-userns.json
```

The satellite image also bundles it (`docker run --rm ghcr.io/enyineer/checkstack-satellite:<version> print-seccomp > checkstack-userns.json`), which works offline.

> [!NOTE]
> If you allow scripts to reach specific hosts (a non-empty network allow list in **Settings > Platform > Script packages > Script safety**), the sandbox plumbs that egress with `slirp4netns`, which needs the TUN device: add `--device /dev/net/tun`. The default policy denies all script egress and does not need it.

If you cannot mount the profile file, `--security-opt seccomp=unconfined` works too (scripts stay non-root and namespaced, with a looser syscall filter). If your platform does not allow these settings, choose **Run the script anyway** (`degrade`) for **If a protection is not available** in **Settings > Platform > Script packages > Script safety**; scripts then run with only a timeout and output limits, which is not a security boundary. See [Script sandbox](/checkstack/developer-guide/security/script-sandbox/) for the full model.

## Quick start

```bash
# Pull the latest image
docker pull ghcr.io/enyineer/checkstack:latest

# Run with required environment variables
docker run -d \
  --name checkstack \
  -e DATABASE_URL="postgresql://user:password@host:5432/checkstack" \
  -e ENCRYPTION_MASTER_KEY="<your-64-char-hex-key>" \
  -e BETTER_AUTH_SECRET="<your-32-char-secret>" \
  -e BASE_URL="http://192.168.1.123:3000" \
  -p 3000:3000 \
  --security-opt seccomp=checkstack-userns.json \
  --security-opt systempaths=unconfined \
  --security-opt apparmor=unconfined \
  ghcr.io/enyineer/checkstack:latest
```

## Browser checks

Browser checks need a Chromium, which the standard image does not ship. To run them on this server, use the `-browser` image in place of `checkstack`:

```bash
docker pull ghcr.io/enyineer/checkstack-browser:latest
```

It needs the same flags as above plus `--device /dev/net/tun`: see [Container settings](/checkstack/user-guide/guides/run-browser-checks/#container-settings). To compare all four images (including the satellite ones), see [Container images](/checkstack/user-guide/installation/images/).

## Docker Compose (recommended)

The Checkstack repository includes a ready-to-use `docker-compose.yml` in the project root that runs both Checkstack and PostgreSQL:

```bash
# Clone the repository (or download just the docker-compose.yml)
git clone https://github.com/enyineer/checkstack.git
cd checkstack

# Create your .env file with required secrets
cat > .env << EOF
POSTGRES_USER=checkstack
POSTGRES_PASSWORD=checkstack
POSTGRES_DB=checkstack
ENCRYPTION_MASTER_KEY=$(openssl rand -hex 32)
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
BASE_URL="http://192.168.1.123:3000" # Must match exactly how you access Checkstack!
EOF

# Start everything
docker compose up -d
```

### Updating the Checkstack image

To update to a newer version:

```bash
# Pull the latest image
docker compose pull

# Recreate containers with the new image
docker compose up -d
```

> [!TIP]
> You can also pin to a specific version by editing the `image:` line in `docker-compose.yml`:
> ```yaml partial
> image: ghcr.io/enyineer/checkstack:<version>
> ```

## Quick start (single container)

If you already have a PostgreSQL database, you can run Checkstack as a single container:

```bash
docker run -d \
  --name checkstack \
  -e DATABASE_URL="postgresql://user:password@host:5432/checkstack" \
  -e ENCRYPTION_MASTER_KEY="<your-64-char-hex-key>" \
  -e BETTER_AUTH_SECRET="<your-32-char-secret>" \
  -e BASE_URL="http://192.168.1.123:3000" \
  -p 3000:3000 \
  --security-opt seccomp=checkstack-userns.json \
  --security-opt systempaths=unconfined \
  --security-opt apparmor=unconfined \
  ghcr.io/enyineer/checkstack:latest
```

## Optional environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `LOG_LEVEL` | `info` | Logging level (debug, info, warn, error) |
| `INTERNAL_URL` | `http://localhost:3000` | Internal RPC URL for backend-to-backend calls. Set to K8s service name (e.g., `http://checkstack-service:3000`) for multi-pod load balancing. |
| `TZ` | (host default) | IANA timezone the AI assistant uses to interpret bare times (e.g. "22:00") when no browser timezone is available, such as automation AI Actions. In-app chat already uses each operator's own browser timezone. Set this to your deployment's local zone (e.g. `Europe/Berlin`) to override the fallback. See [Internal chat](/checkstack/developer-guide/ai/chat/#dates-and-timezones). |

## Onboarding flow

> [!TIP]
> After first start, you'll have to create your first admin user.
>
> Upon opening the page eg. at `http://localhost:3000` you'll be greeted with a signup form.

## Health check

Verify Checkstack is running:

```bash
curl http://localhost:3000/.checkstack/ready
```

It answers `200` once Checkstack has started and can take requests, and `503` until then. See [Health probes](/checkstack/user-guide/reference/health-probes/).

## Troubleshooting

### "ENCRYPTION_MASTER_KEY must be 32 bytes (64 hex characters)"

Your encryption key is not the correct length. Generate a new one using the commands above.

### "BETTER_AUTH_SECRET must be at least 32 characters"

Your auth secret is too short. Generate a longer one using the commands above.

### Onboarding screen does not appear / app loads empty or very slowly

This is almost always caused by a wrong `BASE_URL`. When `BASE_URL` points to an incorrect or unreachable address, the frontend cannot reach the backend for session and onboarding checks, which causes it to silently show empty state.

**Make sure `BASE_URL` matches the EXACT URL YOU put into the browser address bar (including possible LAN IPs or the domain):**

```bash
# Example (Docker on LAN):
BASE_URL=http://192.168.1.123:3000

# Example (Production):
BASE_URL=https://status.example.com
```

You can verify the value your container is using by checking the config endpoint:

```bash
curl http://localhost:3000/api/config
# Expected: {"baseUrl":"http://localhost:3000"}
```

If `baseUrl` in the response points to port `5173` or any other wrong address, update `BASE_URL` in your `.env` file and recreate the container:

```bash
docker compose up -d --force-recreate
```

### Database connection errors


- Verify your `DATABASE_URL` is correct and the database is reachable
- Ensure PostgreSQL is running and accepting connections
- Check firewall rules allow connections between containers

## Next steps

- [Configure authentication strategies](/checkstack/user-guide/reference/authentication-strategies/)
- [Set up notification channels](/checkstack/developer-guide/backend/notifications/strategies/)
- [Create your first health check](/checkstack/developer-guide/backend/healthchecks/strategies/)
