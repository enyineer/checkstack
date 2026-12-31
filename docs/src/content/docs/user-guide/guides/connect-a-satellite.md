---
title: "Connect a satellite"
description: "Create a satellite, run the ready-made command on another machine, and confirm it shows up online so you can run checks from there."
---

A satellite is a small Checkstack program you run somewhere the core server cannot reach directly: another region, another VPC, a customer site, an air-gapped network. Once a satellite is connected, you can pin specific health checks to run from it instead of from the core. For the full mental model, see [Satellites](/checkstack/user-guide/concepts/satellites/).

This walkthrough creates a satellite, starts it on another machine with the command Checkstack writes for you, and checks that it comes online. The other machine needs Docker.

## 1. Open the Satellites page

Open **Settings > Platform > Satellites** (`/settings/satellites`). The page lists every satellite registered on this instance, with name, region, status (online or offline), and version.

If this is your first satellite, the list shows an empty state explaining what satellites are and a **New satellite** button.

## 2. Create the satellite record

1. Click **New satellite**.
2. Fill in the dialog:
   - **Name** - human-readable, for example `EU West Production`.
   - **Region** - a descriptive identifier for the geographic location, for example `eu-west-1`, `us-east-2`, or `datacenter-fra`. This is free text, not an AWS region.
3. Click **Create satellite**.

Checkstack creates the satellite and opens **Copy your satellite token now**.

## 3. Copy the token and the command

The dialog shows the token and the **Client ID**, and a **Command** that already contains both. Two things to check before you copy it:

- **Address of Checkstack** is where the satellite connects to. It starts as the address of your instance. Change it if the other network reaches Checkstack at another address.
- **Image** is **Standard**, or **With browser** if the satellite should run Browser checks.

> [!WARNING]
> Copy the token or the command now. Checkstack keeps only a hash of the token and cannot show it again. If you lose it, open the **...** menu of the satellite in the list and choose **Replace token**. The old token then stops working.

If you run the command as it is, skip to step 7. Steps 4 to 6 explain what it does, for example to start the satellite with another tool. The satellite needs three environment variables:

```env
CHECKSTACK_CORE_URL=https://checkstack.example.com
CHECKSTACK_SATELLITE_CLIENT_ID=<the-client-id>
CHECKSTACK_SATELLITE_TOKEN=<the-token>
```

The satellite opens a WebSocket to `CHECKSTACK_CORE_URL`.

## 4. Pull the satellite image

The satellite ships as a lean Docker image, built from `Dockerfile.satellite` in the repository. It bundles only `healthcheck-*` and `collector-*` plugins, not the full platform.

```bash
docker pull ghcr.io/enyineer/checkstack-satellite:<version>
```

There are two satellite images. Use `checkstack-satellite` unless this satellite should run Browser checks from its network. In that case use `checkstack-satellite-browser` everywhere this guide says `checkstack-satellite`: it is the same program plus a Chromium, and a much larger image. See [Container images](/checkstack/user-guide/installation/images/) for all four Checkstack images.

> [!TIP]
> `<version>` is the version of your Checkstack server, for example `1.0.0`. The ready-made command in the **Create satellite** dialog already has it. Running mismatched versions works in the short term but is not a supported configuration.

## 5. Extract the sandbox seccomp profile

A satellite executes script-based health checks inside the same fail-closed
sandbox as the core, so its container needs a few runtime relaxations (see step 6).
One of them is a tuned seccomp profile that the Docker daemon reads from a file
on the satellite host. The profile ships inside the satellite image, so extract
it once next to where you will run the container. This works offline and in
air-gapped networks - it never touches GitHub or the core:

```bash
docker run --rm ghcr.io/enyineer/checkstack-satellite:<version> \
  print-seccomp > checkstack-userns.json
```

> [!IMPORTANT]
> If you skip the sandbox flags below, the satellite still starts and connects,
> but it will refuse to run every script-based health check (the sandbox is
> fail-closed by default). You will see those checks error instead of execute.

## 6. Boot the satellite container

Start the container with the three environment variables from step 3 plus the
`--security-opt` flags that enable the script sandbox:

```bash
docker run -d \
  --name checkstack-satellite \
  --restart unless-stopped \
  --security-opt seccomp=checkstack-userns.json \
  --security-opt systempaths=unconfined \
  --security-opt apparmor=unconfined \
  -e CHECKSTACK_CORE_URL=https://checkstack.example.com \
  -e CHECKSTACK_SATELLITE_CLIENT_ID=<client-id> \
  -e CHECKSTACK_SATELLITE_TOKEN=<token> \
  ghcr.io/enyineer/checkstack-satellite:<version>
```

> [!NOTE]
> `apparmor=unconfined` is for hosts with AppArmor (Ubuntu, Debian) and changes
> nothing elsewhere. On Ubuntu 23.10 and later the host also blocks unprivileged user namespaces: allow them with `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` (put it in `/etc/sysctl.d/` to keep it after a restart).

> [!TIP]
> If your platform cannot mount the profile file, replace the first flag with
> `--security-opt seccomp=unconfined` (still non-root and namespace-confined,
> just a looser syscall filter). See
> [Script sandbox](/checkstack/developer-guide/security/script-sandbox/) for the
> full security model and the Kubernetes equivalent.

The container fails fast if any of the three variables is missing. Tail the logs to confirm it connected:

```bash
docker logs -f checkstack-satellite
```

You should see lines like:

```text
[satellite] Starting Checkstack Satellite v...
[satellite] Loading health check strategies...
[satellite] Core URL: https://checkstack.example.com
[satellite] Client ID: <client-id>
[satellite] Connected to core
```

If you see `WebSocket close` or authentication errors instead, double-check the URL, client ID, and token. The token must match the one the dialog showed in step 3 exactly.

## 7. Confirm the satellite is online

Back in Checkstack, refresh the **Satellites** page. The new satellite should now show:

- **Status** - `online` (green badge).
- **Version** - the satellite container version it reported at handshake.

The status updates in real time via WebSocket signals. If the satellite drops the connection, the badge flips to `offline` within a few seconds.

## 8. Assign a health check to the satellite

The point of the satellite is to run checks from its location. Execution is a per-**assignment** property (a check on a specific system), NOT a property of the check template itself. So you pin execution on the check's assignment to the system:

1. Open **Monitors > Health checks** (`/health-checks`) and click the check to open its editor (`/health-checks/<configId>`).
2. Under **Where it runs**, tick your new satellite in **Locations** under **For all systems** to run every system's check from it. To do it for one system only, select that system's row and choose **Override** next to **Locations**.
3. Leave **Local (the Checkstack server)** ticked to run from both, or untick it to run only from the satellite (keep at least one location).
4. Click **Save**.

Only network strategies can run remotely (HTTP, TCP, ping, DNS, and similar). A check that must run on the core server does not offer a satellite.

For a Browser check, **Locations** also shows which locations cannot run it. A satellite on the standard image (or the Checkstack server without a browser) is listed with the reason and is not offered for new selections, so you only pick locations that can run the check. A location that was already selected stays visible with a warning.

A satellite tells Checkstack which check types its host cannot run, for example Browser checks on a satellite that runs from the normal image. Checkstack then refuses to assign a check of that type to it: saving fails with a message naming the satellite and why (for example "Paris has no browser installed."). The satellite's **Edit** dialog lists the check types it cannot run. A satellite that has not reported yet (an older one, or one that never connected) is not refused.

The next run executes on the satellite. The result returns through the WebSocket and lands in the check history alongside core-executed runs. The run's page (open a run from the system's **Checks** tab) shows which satellite produced it.

## Telemetry forwarding and scraping

A satellite can also relay logs and metrics for the zone it runs in, so shippers
and exporters inside a private network reach Checkstack over the satellite's
single outbound connection rather than needing their own hole to the core. This
is off by default and turned on with environment flags. For the concept and the
two authorization models, see
[Forwarding telemetry and scraping metrics](/checkstack/user-guide/concepts/satellites/#forwarding-telemetry-and-scraping-metrics).

Set any of these on the satellite container. Enabling any receiver or scrape flag
implies the telemetry channel, so you do not set `CHECKSTACK_SATELLITE_TELEMETRY`
by hand unless you want the channel with no local receiver:

```env
# Forwarding channel (implied by any flag below).
CHECKSTACK_SATELLITE_TELEMETRY=1

# HTTP log + metric receivers: /v1/logs, /ingest, /v1/metrics, /ingest/metrics.
CHECKSTACK_SATELLITE_LOG_RECEIVERS=1
CHECKSTACK_SATELLITE_RECEIVER_PORT=4318
CHECKSTACK_SATELLITE_RECEIVER_HOST=0.0.0.0

# RFC 5424 syslog listener.
CHECKSTACK_SATELLITE_SYSLOG=1
CHECKSTACK_SATELLITE_SYSLOG_PORT=6514
CHECKSTACK_SATELLITE_SYSLOG_HOST=0.0.0.0
CHECKSTACK_SATELLITE_SYSLOG_TLS_CERT=/etc/checkstack/syslog.crt
CHECKSTACK_SATELLITE_SYSLOG_TLS_KEY=/etc/checkstack/syslog.key
CHECKSTACK_SATELLITE_SYSLOG_MAX_CONNECTIONS=1024

# Satellite-side pull execution of bound telemetry sources
# (Prometheus scrape, Kubernetes events).
CHECKSTACK_SATELLITE_TELEMETRY_PULL=1
```

Whichever you enable, publish the matching ports so producers inside the zone can
reach them, for example `-p 4318:4318` for the HTTP receivers and `-p 6514:6514`
for syslog when you boot the container in step 6. The satellite reports what it can do
(`telemetry`, `log-receivers`, `syslog`, `telemetry-pull`) to the core, and the
list shows it under **Extra features**.

> [!NOTE]
> Pull execution needs no port published: the satellite polls the target outbound
> and forwards the records over its existing WebSocket. Bind a pull telemetry
> source (a Prometheus scrape, a Kubernetes events poll) to the satellite in the
> source editor. See
> [Scrape or forward metrics through a satellite](/checkstack/user-guide/guides/ship-metrics/#scrape-or-forward-metrics-through-a-satellite).

To wire shippers and exporters against these surfaces, follow
[Ship logs to a stream](/checkstack/user-guide/guides/ship-logs/#forward-logs-through-a-satellite)
and
[Ship metrics to a stream](/checkstack/user-guide/guides/ship-metrics/#scrape-or-forward-metrics-through-a-satellite).

## 9. Manage the satellite over time

- **Replace token** - in the **...** menu of the satellite. The old token stops working at once, and the satellite is offline until it runs with the new one. The dialog shows a command that removes the old container and starts a new one; add options you set yourself, such as published ports, again. You can also set `CHECKSTACK_SATELLITE_TOKEN` yourself and start the container again.
- **Delete** - in the same menu, removes the satellite. Any assignments pointing at it fall back to core execution.
- **GitOps managed** - if you manage satellites declaratively, see the `kind: Satellite` schema in [GitOps kind reference](/checkstack/user-guide/reference/gitops-kinds/). The bcrypt token is never expressed in YAML; you still use **Replace token** to get one.

## See also

- [Satellites](/checkstack/user-guide/concepts/satellites/) - the mental model.
- [GitOps kind reference](/checkstack/user-guide/reference/gitops-kinds/) - declaring satellites in YAML.
- [Set up your first health check](/checkstack/user-guide/guides/first-health-check/) - the prerequisite for pinning a check to a satellite.
