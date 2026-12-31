---
title: "FAQ"
description: "Short answers to the questions operators ask most often - incidents, databases, backups, plugin uninstall behavior, secrets, and replicas."
---

This page collects the questions that come up most often when running Checkstack in anger. Each answer is short and links to the canonical source for detail.

## Are incidents auto-created?

**Not by default.** Checkstack does not open an incident on its own when a health check fails. Out of the box, a failing check produces an unhealthy status and, depending on what people follow, a notification - but the platform leaves the decision of "is this incident-worthy?" to a human.

The rationale: unconditional auto-creation produces noise. The platform's job is to surface the failing state; whether that warrants an incident timeline, an SLA breach, or a public status update is a judgment call.

**You can opt in through automation.** Checkstack ships an `incident.create` automation action, so you can build an automation on health signals (for example `healthcheck.system_degraded` with a dwell window, or a flapping window) whose action opens an incident, and a follow-up automation that resolves it on recovery. Set `dedupe_open_for_system: true` to keep one open incident per system. Nothing is seeded for you; you build exactly the rules you want. See [Build auto-incident automations](/checkstack/user-guide/guides/customise-auto-incident/) and [Automations](/checkstack/user-guide/concepts/automations/).

## Where did my notification subscriptions go?

They became **follows**. Instead of subscribing to a system or group per notification type, you use the **Follow** button wherever something is shown: a system, a group, an incident, a maintenance window, a health check, a satellite, or a list page to follow everything of one alert type. When you upgrade, every existing subscription becomes a follow automatically, so nobody gains or loses a notification.

**Settings > Personal > Notification settings > Following** (`/settings/notifications/subscriptions`, the same URL as before) lists everything you follow or muted. See [Notifications](/checkstack/user-guide/concepts/notifications/#who-gets-what-following).

## Can I use SQLite?

**No.** Checkstack requires PostgreSQL. The platform pins the `pg` driver in `core/backend` and every plugin's drizzle config; the Drizzle dialect is hardcoded to `postgresql`. Plugin tables are also isolated through PostgreSQL schemas (`plugin_<id>`), which SQLite doesn't have.

Any reachable Postgres 14+ instance works. The reference `docker-compose.yml` ships with Postgres 16. Managed services like Neon, Supabase, or RDS are fine - they connect through the standard `DATABASE_URL`.

## What happens after a downtime?

Work that was due while Checkstack was not running is caught up when it starts:

- Checks run again at once, and cleanups, imports and syncs are done late.
- Messages, on-call alerts and automations about something more than an hour old are left out. A phone call is not placed after 15 minutes, and "it recovered" is still sent for a day.
- A problem that is **still there** is not forgotten. When a check reports it again, its message and its on-call alert go out as usual.
- An automation run that was waiting for a delay or an event ends as failed when its next step is more than an hour late. The run says so.
- A maintenance window that began or ended meanwhile changes its status, without a message.

**Settings > Platform > Queue and cache** shows how many jobs were left out in the last week, and for what.

## Can I run several servers?

**Yes, with caveats.** The platform is built for multi-instance operation: plugin installs, uninstalls, and config changes are broadcast across replicas; the queue and cache layers have multi-instance backends (BullMQ, Redis) you can swap to from **Settings > Platform > Queue and cache** (`/settings/queue-and-cache`).

To run more than one replica:

1. Select the BullMQ queue (it needs a Redis server) instead of the default in-memory queue, which is per process and does not coordinate work across replicas. Waiting jobs and schedules move over when you save, and the other replicas follow within seconds. Keep Redis' `maxmemory-policy` at `noeviction` (its default), or it may drop jobs. Give Redis a persistent volume (or a replica with the same data) too: the jobs that wait and the schedules live only there. When Redis comes back empty, Checkstack creates the schedules again within about a minute, but the jobs that waited are lost.
2. Use a multi-instance cache plugin (e.g. Redis) for the same reason. Together the two need four Redis connections per replica: three for the queue, one for the cache. Count twice as many during a rolling update.
3. Set `INTERNAL_URL` on each replica to a cluster-internal address so internal RPC skips the external load balancer. See [Configuration reference](/checkstack/user-guide/reference/configuration/#core).
4. Make sure all replicas read from the same Postgres database and use the same `ENCRYPTION_MASTER_KEY` and `BETTER_AUTH_SECRET`.

> [!IMPORTANT]
> The default Docker compose file is single-replica. Multi-replica deployments need the queue and cache backends configured for distribution before you scale out.

## How do I back up Checkstack?

Take a Postgres dump:

```bash
docker exec checkstack-postgres-1 pg_dump -U checkstack checkstack \
  | gzip > checkstack-$(date +%F).sql.gz
```

That's almost everything: every system, health check, incident, maintenance, integration credential, plugin install (the tarball is stored in `plugin_artifacts` as `bytea`), and per-plugin schema data lives in the one Postgres database.

The two pieces you also need to keep:

1. **Your `.env` file**, in particular `ENCRYPTION_MASTER_KEY`. Without it, every encrypted secret in the dump is unreadable.
2. **The `runtime_plugins/` directory** (or the folder `CHECKSTACK_RUNTIME_PLUGINS_DIR` names) if you want to skip the re-extract step on a fresh boot. It's not strictly required - the platform rebuilds it from `plugin_artifacts` on startup - but having it speeds up first boot after a restore.

To restore:

```bash
gunzip < checkstack-2026-05-26.sql.gz \
  | docker exec -i checkstack-postgres-1 psql -U checkstack checkstack
```

Start the container with the same `ENCRYPTION_MASTER_KEY` and `BETTER_AUTH_SECRET` as the source install.

## What happens to my data if I uninstall a plugin?

By default, **nothing destructive**. The uninstall dialog shows two opt-in checkboxes:

- **Delete the plugin's database tables** - drops the plugin's Postgres schema (`plugin_<id>`) and all its tables. Off by default.
- **Delete the plugin's settings** - removes the plugin's rows from `plugin_configs`. Off by default.

If you leave both off, you can re-install the same plugin later and pick up where you left off.

If you tick **Delete the plugin's database tables**, the data is gone (`DROP SCHEMA ... CASCADE`). Take a Postgres backup first.

Plugins that other installed plugins depend on cannot be uninstalled in isolation. The uninstall dialog lists dependents and asks you whether to cascade the uninstall. See [Plugin troubleshooting](/checkstack/user-guide/troubleshooting/plugins/#uninstall-behavior).

## Where are my secrets stored?

Encrypted in Postgres, in the per-plugin `plugin_configs` table (and, for some plugin-specific secrets, in plugin-owned tables). Encryption is AES-256-GCM with the key in `ENCRYPTION_MASTER_KEY`. Secrets are encrypted before they leave the application layer, so the database holds only ciphertext.

For generation, rotation, and the contract guarantees see [Secret encryption](/checkstack/user-guide/reference/secret-encryption/).

## How do I change my admin password?

From the UI:

1. Sign in as the admin.
2. Open **Settings > Personal > Profile** and click **Change password** (`/settings/profile/password`).
3. Enter your current password and the new one, then click **Change password**.

For a forgotten admin password where you're the only admin: if you have the credential auth strategy enabled, click **Forgot password?** on the sign-in page; the reset link is dispatched through your configured notification strategy. If the reset link cannot reach you (no notification channel yet), set a new password in the database:

1. Create the hash of a new password (8 to 128 characters) in the Checkstack container. The command asks for the password and prints the hash.

   ```bash
   docker exec -it -w /app/core/auth-backend checkstack-checkstack-1 \
     bun -e 'import { hashPassword } from "better-auth/crypto"; console.log(await hashPassword(prompt("New password:") ?? ""))'
   ```

2. Store the hash for your account. The people are in the table `plugin_auth."user"`, their passwords in `plugin_auth.account`.

   ```bash
   docker exec -i checkstack-postgres-1 psql -U checkstack checkstack <<'SQL'
   UPDATE plugin_auth.account SET password = 'PASTE_THE_HASH', updated_at = now()
   WHERE provider_id = 'credential'
     AND user_id = (SELECT id FROM plugin_auth."user" WHERE lower(email) = lower('admin@example.com'));
   SQL
   ```

   `UPDATE 1` means it worked. `UPDATE 0` means that no account with this email address has a password.

3. Sign in with the new password. Then open **Settings > Personal > Profile** and click **Sign out all other sessions** under **Sessions and connected apps**.

If signing in with a password is turned off, turn it on again first with the [break-glass command](/checkstack/user-guide/guides/connect-sign-in-methods/#break-glass-cli).

## How do I disable a compromised user?

1. Open **Settings > Organization > Teams and access > Users** (`/settings/access/users`).
2. Find the user and use the **Delete user** action. Deleting removes their access everywhere at once: sessions, access tokens, connected AI tools, roles and teams. API applications they created keep working and now belong to you, so replace the secret of any application whose key they may still know.

If you want to keep the account and only take its access away for a while, do all of this. Roles, teams, running sessions and API applications give access independently of each other, so note the roles and teams first if you want to restore them later:

1. In the list of users, click **Edit roles** in the person's row, clear every role and save.
2. Open every team they belong to (**Settings > Organization > Teams and access > Teams**). Click **Remove manager** if they manage it, then **Remove**.
3. Back in the list of users, open the row's menu, choose **View sessions** and click **Sign out everywhere**. This also disconnects their connected apps.
4. Open **Settings > Organization > Teams and access > Applications** and click **Replace secret** for every API application whose secret they may know, including the ones they created. An application has its own roles and teams, so the steps above do not limit it. Give the new secret to whatever uses the application.

They can still sign in, and their API tokens stay valid, but neither can do more than a signed-in person without roles and teams. If they sign in through a directory that assigns roles, block them there too: the next sign-in gives them those roles again. To end the sign-in and the tokens as well, delete the user.

Either way, rotate `BETTER_AUTH_SECRET` if you suspect their session cookie was lifted - rotating the secret invalidates every cookie in flight, not just theirs.

## My satellite is offline. Will check results be lost?

Results that were already measured are not lost: the satellite keeps them in memory and sends them when it is connected again. But it starts no checks while it is disconnected, so the time without a connection is a gap in the history of its checks. Restarting the satellite loses the results it had not sent yet.

If a satellite is going down for a planned maintenance window longer than a few minutes, schedule a Checkstack maintenance window covering the systems it serves so missing results don't fire false alarms.

## Can I export historical check data?

Yes - the public REST API exposes the aggregated history endpoints. A SQL `COPY` against the `health_check_runs` and `health_check_aggregates` tables also works for one-off exports. See [Retention and limits](/checkstack/user-guide/reference/retention-and-limits/) for what's actually in each table.

## Does Checkstack call out to the internet?

The platform itself does not phone home. The only outbound calls are made by:

- **Plugin installs from npm / GitHub** - on demand, when you click Install.
- **Integration connections** - when an automation action calls out (Jira, Teams, Webex, webhooks, ...).
- **Notification plugins** - when a notification fires.

Everything else is purely internal. You can run a fully offline install by pre-loading plugin tarballs via the **File upload** tab of **Settings > Platform > Plugins > Install plugin**.

## Do I need TLS in front of Checkstack?

For any production deployment, yes. Sessions and API keys are bearer credentials; TLS is mandatory for confidentiality. The simplest setup is to terminate TLS at a reverse proxy (Caddy, Traefik, nginx) and point `BASE_URL` at the public `https://` URL. The platform itself does not terminate TLS - it expects to receive HTTP from the proxy.

## Where to go next

- [Configuration reference](/checkstack/user-guide/reference/configuration/) - every env var, with defaults.
- [Installation troubleshooting](/checkstack/user-guide/troubleshooting/installation/) - boot failures and `BASE_URL` issues.
- [Plugin troubleshooting](/checkstack/user-guide/troubleshooting/plugins/) - install, upgrade, uninstall failures.
- [Notification troubleshooting](/checkstack/user-guide/troubleshooting/notifications/) - when alerts don't arrive.
