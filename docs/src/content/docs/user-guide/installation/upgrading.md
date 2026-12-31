---
title: Upgrading
description: How to pin image tags, plan a safe upgrade, and how Checkstack versions its packages and APIs.
---

Checkstack ships a new Docker image on every release. Upgrades are usually one image tag bump away. Your data and settings are migrated automatically when the new version starts; you never run a migration, save a setting again or follow an order. This page covers the version policy, how to roll out the new tag, and how to roll back.

## The current version policy

From 1.0 on, Checkstack follows standard SemVer:

- A breaking change to a package is a **major** bump, and the release notes list it under a "Breaking changes" heading.
- New features are minor bumps; fixes are patch bumps. Patch versions never include breaking changes, so you can pick them up once you have a green run on a representative pre-prod environment.
- A breaking change to an RPC contract ships as a new contract version served next to the old one (see [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/)). What 1.0 looks like after an upgrade from 0.x: [Upgrading to 1.0](/checkstack/user-guide/installation/upgrading-to-1-0/).

## Pin your image tag

> [!CAUTION]
> Never use `:latest` in a production deployment. `latest` is whatever was published most recently and changes silently the next time someone pulls the image. That makes upgrades non-deterministic and rollbacks lossy.

Always pin to a specific version:

```yaml
# docker-compose.yml
services:
  checkstack:
    image: ghcr.io/enyineer/checkstack:<version>
```

```yaml
# Kubernetes
containers:
  - name: checkstack
    image: ghcr.io/enyineer/checkstack:<version>
```

Replace `<version>` with the exact tag you want to run (for example, the latest entry from [GitHub releases](https://github.com/enyineer/checkstack/releases)). When you decide to upgrade, change the tag on purpose. Your version control system (Git) is now the canonical record of what version you ran when.

> [!TIP]
> If you prefer not to chase patch releases manually, pin to a minor-locked tag where the project publishes one (for example, the leading `<major>.<minor>` segment). The minor still moves but you avoid being surprised by a minor bump.

## Before you upgrade

The two-minute pre-flight check:

1. **Have a recent database backup.** Checkstack stores plugin artifacts and encrypted secrets in Postgres. A backup is your only rollback path if a migration fails. See the backup notes in [Docker Compose](/checkstack/user-guide/installation/docker-compose/) or your Kubernetes Postgres operator docs.
2. **Note your `ENCRYPTION_MASTER_KEY`.** You will need it after restore. Losing it means losing every encrypted secret.
3. **Plan downtime.** Single-replica deployments take a brief outage during the restart. With several replicas you can roll them one by one: old and new versions run side by side on the same database. Until the last old replica stops, a health check run that it picks up can be skipped; a new replica does the next one. Do not change automations until the last old replica stops: a password or token typed into a step is kept in the secret storage when you save, and an old replica cannot read it there. For the same reason a new replica moves the values of existing automations only ten minutes after it started. The upgrade from 0.x to 1.0 is the exception: stop every old replica before you start the new version, see [Upgrading to 1.0](/checkstack/user-guide/installation/upgrading-to-1-0/#more-than-one-server).

## Large tables and new indexes

Upgrades that add an index to an existing table, such as the health-check run history, build it online automatically while the platform starts. The index is created with `CREATE INDEX CONCURRENTLY`, so writes to the table are not blocked, and the log shows each index with its table and build time. You do not run any SQL beforehand. On very large tables the build can take minutes and startup waits for it. If you run several replicas, one builds the index and the others wait for it to finish.

## Database servers in another time zone

Checkstack works in UTC on every database connection, whatever time zone the PostgreSQL server uses. The reference compose file and most managed databases are on UTC already, so nothing changes there.

Releases before 1.0 stored times in the zone of the server. If your server is not on UTC (`SHOW timezone;` in `psql`), times stored before the upgrade stay shifted by the server's offset. On a server east of UTC the newest of them lie in the future for that many hours after the upgrade, so give a check until then before you rely on its status and history. Times stored after the upgrade are correct.

## The upgrade itself

### Docker Compose

```bash
# 1. Edit docker-compose.yml: bump the image tag.
# 2. Pull the new image:
docker compose pull checkstack

# 3. Recreate the container:
docker compose up -d --force-recreate
```

The new container starts, runs database migrations for every plugin, and flips readiness to true when init completes. Watch the logs:

```bash
docker compose logs -f checkstack
```

### Kubernetes

```bash
# 1. Edit deployment.yaml: bump the image tag.
# 2. Apply:
kubectl apply -f deployment.yaml

# 3. Watch the rollout:
kubectl -n checkstack rollout status deploy/checkstack
```

With `strategy.type: Recreate` (recommended for single-replica deployments), Kubernetes stops the old pod and starts the new one in sequence. The Service stops sending traffic until the readiness probe is green, so users see "service unavailable" rather than partial responses while migrations run.

> [!NOTE]
> Migrations run automatically on startup. There is no separate migration step you need to schedule. Each plugin owns its own Postgres schema and applies its own migrations on boot.

## Satellites

Update satellites whenever it suits you, before or after the core. A satellite on an older version keeps running its checks and forwarding telemetry to a newer core, and the other way round.

## Runtime-installed plugins after a restart

Plugins installed at runtime (from **Settings > Platform > Plugins** via npm, GitHub, or uploaded tarballs) are persisted in Postgres as `bytea` blobs in the `plugin_artifacts` table. On boot, the platform loads every plugin from that table.

That means:

- After a restart (upgrade or otherwise), all your runtime-installed plugins come back without you doing anything.
- A fresh replica boot reconstructs the full plugin set from the database.
- You do not need to "reinstall" plugins after every upgrade.
- A plugin the new release does not support is left out and shown as "Not running" on the Plugins page. Its data stays.

> [!TIP]
> Because plugin artifacts live in the database, your Postgres backup also backs up your plugin set. Restoring the database to a fresh container also restores its plugins.

## After the upgrade

A quick post-flight check:

1. **Hit `/.checkstack/ready`.** It should return 200. If it returns 503 for more than a few minutes, see [Installation troubleshooting](/checkstack/user-guide/troubleshooting/).
2. **Log in.** Open `BASE_URL` and confirm the UI loads. New features from the release notes should be visible.
3. **Verify health checks still run.** Open a system's **Checks** tab (`/systems/<id>/checks`) and confirm the latest run timestamp is recent.
4. **Verify external delivery still works.** Send a test notification, or check **Settings > Organization > Notification routing > Deliveries** (`/settings/notification-routing/attempts`) for recent successful entries.
5. **Read the notice.** If the upgrade changed how something works on your instance, administrators see it once in the app, and later under **Settings > About this installation > Updates**, section **What changed**.

## Rolling back

Rollback is the same flow in reverse: change the image tag back, restart the container. There are two caveats:

- **Database migrations are not auto-reversed.** Most Checkstack migrations are additive (new columns with defaults, new tables); those are safe to leave behind when running an older image. Destructive migrations are the exception; if the release notes flag one, plan to restore the database from backup as part of the rollback rather than just changing the tag.
- **Runtime plugins built against the new core may not load against the old core.** If you upgraded plugin versions on **Settings > Platform > Plugins** during the same window, downgrade them as well or be ready to remove the incompatible ones from the UI.

For anything more complex than a quick patch-version revert, restoring from your Postgres backup is the cleanest path.

## Long-running deployments

Two patterns that matter over time:

- **Keep up with patches.** Patch releases include bug and CVE fixes. Falling behind makes future upgrades scarier because you have to absorb many minors at once.
- **Re-test backup restores periodically.** A backup you have never restored from is not a backup. Pick a quarterly cadence to restore your dump to a throwaway environment and confirm the restored stack starts.

## Where to go next

- [Docker Compose](/checkstack/user-guide/installation/docker-compose/) and [Kubernetes](/checkstack/user-guide/installation/kubernetes/) for the day-1 install.
- [Configuration reference](/checkstack/user-guide/reference/) for every environment variable a release might add.
- [Installation troubleshooting](/checkstack/user-guide/troubleshooting/) for common upgrade failures.
- [Secret encryption](/checkstack/user-guide/reference/secret-encryption/) for the encryption model and rotation flow.
