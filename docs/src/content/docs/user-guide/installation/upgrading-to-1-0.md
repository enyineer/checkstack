---
title: Upgrading to 1.0
description: Start the new version and everything is moved over for you. What looks and works differently in Checkstack 1.0.
---

Start the 1.0 image on your existing database. Everything is migrated for you: accounts, roles, teams, systems, health checks and their history, automations, dashboards, status pages, channels, secrets and script packages. There is no script to run, no setting to save again and no order to follow. If you run several replicas, [stop the old ones first](#more-than-one-server).

```yaml
# docker-compose.yml
services:
  checkstack:
    image: ghcr.io/enyineer/checkstack:<version>
```

You can come from any 0.x version or release candidate. Several new instances may start at once, and a start that is interrupted continues where it stopped. Take a database backup first, as for every upgrade (see [Upgrading](/checkstack/user-guide/installation/upgrading/)).

What you built around Checkstack keeps working too: bookmarks and links in old messages redirect, scripts and API keys written for 0.x get the answers they expect, satellites on the old version keep reporting, log and metric shippers keep their addresses and tokens, and manifests in your Git repositories keep syncing as they are (see [GitOps files](#gitops-files)).

> [!NOTE]
> GitOps can now read from more than GitHub and GitLab. Add a provider of a new type, such as Backstage, only after the last 0.x instance has stopped: a 0.x instance does not know the new type.

> [!TIP]
> After the upgrade, administrators see a short notice with the changes that affect this instance. The list stays under **Settings > About this installation > Updates**, section **What changed**. If something needs a change outside Checkstack, it says exactly what.

## More than one server

Stop every 0.x replica before the first 1.0 replica starts. The new version moves some data to a new place when it starts. An old replica that still runs then shows errors on some pages, such as the notification settings, and can miss check results while the new version migrates the database. Nothing is damaged: the errors end when the old replica stops.

```bash
# Kubernetes: stop the old replicas, then start the new version
kubectl -n checkstack scale deploy/checkstack --replicas=0
kubectl -n checkstack wait --for=delete pod -l app=checkstack --timeout=5m
kubectl apply -f deployment.yaml
```

Checkstack is unavailable until the first new replica is ready. With `strategy.type: Recreate`, Kubernetes stops the old replicas for you. Upgrades after this one can go replica by replica again.

## What looks different

- The sidebar has seven areas and **Settings** at the bottom. [Navigation changes](/checkstack/user-guide/reference/navigation-changes/) says where every page went.
- **Home** lists what needs attention. Your home dashboard is pinned below it.
- Names are in plain sentence case, a system without checks shows "No data" instead of "Up", and a `minor` incident is called "Informational".
- Emails and the assistant have a new look. A brand color you chose is kept.

## What works differently

- **Guests see nothing by default.** Visitors who are not signed in keep published status pages, wall links and public dashboards. If you had taken one of these away from them, it stays closed. The page **Settings > Organization > Teams and access > Visitors** lists what is open to them, and there you choose what else they may see, or nothing at all.
- **Roles are built from capabilities.** Every custom role keeps what it could do. A few permissions were merged, so a role that held one part of "create, change and delete roles" holds all of it.
- **A team's role on a system covers what belongs to it**, and a private system hides its incidents, maintenances, checks and SLOs from everybody else. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/).
- **A first sign-in through LDAP, SAML or GitHub is never connected to an existing person by email alone.** That person or an administrator approves it once. People who signed in that way before are not affected. See [Connect sign-in methods](/checkstack/user-guide/guides/connect-sign-in-methods/).
- **A phone rings only for on-call alerts.** Problems you follow still reach your other channels and the bell. To be called for them too, open your phone channel under **Settings > Personal > Notification settings** and set [What to send here](/checkstack/user-guide/concepts/notifications/#what-each-channel-receives). You do not have to do anything.
- **Alerts are problems with a start and an end.** A check that goes up and down sends four messages instead of one per change. See [Problems](/checkstack/user-guide/concepts/problems/).
- **Several instances share the work of the BullMQ queue.** Before 1.0 every instance ran all scheduled work itself after a restart. Work that is still waiting in Redis is taken over; nobody gets a message about something long past.
- **An automation set to "Wait, then run" now waits.** It runs one at a time, and new events start in the order they arrived. Before, it started runs side by side, up to its limit, and dropped the events above it. You do not have to do anything. If an automation should run several times at once, set **If it is already running** to **Run both**. See [Automations](/checkstack/user-guide/concepts/automations/).
- **A cron or interval trigger starts when you save the automation**, and starts only that automation.
- **You follow things instead of subscribing to groups.** Everybody follows what they were subscribed to. Anomaly alerts reach people whose role includes "View anomalies".
- **The AI analysis step of an automation needs the permission to use the assistant.** Service accounts of automations that already have such a step are given a role called "AI steps in automations" during the upgrade, so they keep running. Give the permission yourself to accounts you use for this step from now on.
- **New health check rules are stricter about missing fields.** The rules you already have keep giving the same result until you change what they compare. See [Health checks](/checkstack/user-guide/concepts/health-checks/).
- **The language of phone calls belongs to the call flow.** If you tried voice calls on a release candidate: the **Language** setting of the phone channel is gone, and each call flow has its own **Language** (English or German). Your flows are English and say what they said before. See [Languages](/checkstack/user-guide/concepts/call-flows/#languages).

## GitOps files

GitOps files now write `apiVersion: checkstack.dev/v1`, and every reference names the `apiVersion` of its target:

```yaml partial
spec:
  systemRef:
    apiVersion: checkstack.dev/v1
    kind: System
    name: payments-api
```

Files that you synced before the upgrade keep working without a change. Each object whose file is written the old way shows a warning on its sync status, under **Settings > Organization > GitOps**, that names the place and what to write. A new object must use the current form, or it fails with the same list. See [Deprecated spelling](/checkstack/user-guide/concepts/gitops/#deprecated-spelling).

## Bugs of earlier versions that 1.0 fixes

- **Work was lost with the BullMQ queue.** A background job that failed was tried once and then dropped, although it was meant to be repeated. When several parts of Checkstack waited for the same event, only one of them got it. Failed work is now repeated, and every part gets the event.
- **Some passwords and keys were stored unencrypted.** This happened to a secret inside a group of settings: the custom CA certificate of an LDAP sign-in, a Vault credential from an early version and the backup of integration connections. Such a value could also be returned to an administrator who opened the settings. Checkstack now encrypts them wherever they are, including the ones already stored, and never sends them back.
- **An automation could ignore its mode.** While a run was working, `single` did not skip a new event, `restart` did not stop the old run and canceling a run had no effect. All three now do what they say, and a step that takes longer than a minute is no longer executed twice. If an automation with `single` must react to every event, change its mode to `parallel`. Automations that an early version made from webhook subscriptions are changed for you, unless you added a waiting step or a mode per context to them. See [Automations](/checkstack/user-guide/concepts/automations/).
- **A deleted automation came back.** An automation that an early version made from a webhook subscription was created again at every start. It stays deleted now. One that you deleted before this upgrade can appear a last time: delete it once more.
- **A plugin that changed its id looked empty.** Its data was still in the database, but the plugin started with new, empty tables. The old data is now found and moved to the new id. If both ids hold data, administrators see a banner and choose; nothing is deleted.
- **Automations could not post to Microsoft Teams.** Microsoft does not let the app registration that a Teams connection used post channel messages. A connection now holds the URL of a Teams workflow instead. Create one in the channel, then open **Settings > Organization > Integrations**, choose Microsoft Teams and paste the URL into a connection.

## Plugins you installed yourself

A plugin states which Checkstack versions it supports. One that does not support this version stays switched off and keeps its data; the notice after the upgrade names it, and so does **Settings > Platform > Plugins**. Install a version made for 1.0 when its author publishes one.

If you install plugins from GitHub Enterprise with an access token, name the host the token belongs to in one more environment variable, for example `GITHUB_TOKEN_HOST=github.example.com`. See [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/). Plugins that are already installed are not affected.

If you write plugins or maintain an API client, read [Plugin API overview](/checkstack/developer-guide/getting-started/plugin-api-overview/) and [API changes in 1.0](/checkstack/developer-guide/reference/api-changes-1-0/).
