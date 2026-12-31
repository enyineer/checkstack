---
title: Hooks reference
description: Every public hook a plugin can emit or subscribe to, the generic resource lifecycle contract, and the naming rule for hook ids.
---

A hook is a typed, named event: an id plus a zod payload schema. Plugins emit hooks with `emitHook` and subscribe with `onHook`; the platform delivers them over the event bus. At 1.0 a public hook's id and payload are a plugin contract, so this page lists every one of them.

## Naming rule

Every hook id is `<pluginId>.<noun>.<event>`:

- Exactly three dot-separated segments; core hooks use `core.<noun>.<event>`.
- Lowercase letters and digits; hyphens only inside a segment (`system-references`), never camelCase or underscores.
- The event is past tense: `created`, `resolved`, `check-failed`.
- A hook declares an integer `version` and a one-sentence `description`.
- A public hook lives in its owner's `*-common` or `*-backend-api` package (core hooks in `@checkstack/backend-api`), never in `@checkstack/common`. Plumbing between parts of one plugin is marked `internal: true` and may stay in the owner's `*-backend`.

```ts
import { defineHook } from "@checkstack/common";
import { z } from "zod";

export const incidentResolvedHook = defineHook({
  plugin: pluginMetadata,
  id: "incident.resolved",
  version: 1,
  description: "An incident was resolved.",
  payload: z.object({ incidentId: z.string(), systemIds: z.array(z.string()) }),
});
```

Renaming a hook keeps its old id in `legacyIds`; the event bus keeps draining the old queue into the same consumer groups, so deliveries queued across an upgrade are not lost. List the old ids oldest first, and append when you rename again: the queue keeps the name of the first entry. Only undelivered rows of `hook_outbox` hold a hook id in the database.

In this repository, `scripts/hook-contract.test.ts` enforces the pattern, the version and description, the home package and uniqueness.

A plugin emits only hooks whose id starts with its own plugin id. To announce that one of your objects was created, changed or deleted, use `emitResourceLifecycle`. The payload is checked when you emit it and parsed again on delivery, so the schema's output must also be a valid input: defaults and `z.coerce.date()` are fine, a `.transform()` to another type is not and does not compile.

## Subscribe and choose a mode

```ts
afterPluginsReady: async ({ onHook }) => {
  // Once per cluster, retried: anything that writes or calls out.
  onHook({
    hook: incidentResolvedHook,
    listener: async ({ incidentId }, meta) => {
      await closeTicket({ incidentId, idempotencyKey: meta?.eventId });
    },
    options: {
      mode: "work-queue",
      workerGroup: "ticket-close",
      staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
    },
  });

  // On every instance, not retried: state of this process.
  onHook({
    hook: scriptPackagesChangedHook,
    listener: async () => reloadPackages(),
    options: { mode: "broadcast" },
  });
},
```

`options.mode` is required. With one instance all modes look the same; the wrong one breaks with several.

| Mode | Who runs the listener | When it throws |
|---|---|---|
| `work-queue` | One instance per event | Delivered again after 2, 4, 8, ... seconds, `maxRetries` times (3 by default) |
| `broadcast` | Every running instance | Logged, not delivered again |
| `instance-local` | This process, for hooks emitted with `emitLocal` | Logged |

- **A work-queue listener must be idempotent.** It can see an event twice: it failed half way, or its instance died. `meta.eventId` is the same for every delivery of one event and for every subscriber.
- **`staleAfterSeconds` is required with `work-queue`.** While no instance runs, events wait, and all of them arrive at the next start. Use `OUTWARD_STALE_AFTER_SECONDS` (one hour) when the listener tells somebody or starts something, and `"never"` when it cleans up or brings data in line. `meta.occurredAt` says when the event happened. See [Old jobs](/checkstack/developer-guide/backend/queue-system/#old-jobs).
- **An event waits for its worker group** while no instance runs, up to a week. A broadcast reaches the instances that run now.
- **A payload that does not match the hook's schema** is logged and dropped without retries.
- **Events can arrive out of order**, and a retried one arrives late. Re-read the current state instead of trusting the event to be the newest.
- `onHook` returns a function that ends the subscription. The platform ends all of them when your plugin is uninstalled, and then also discards the events that wait for your worker groups. During an upgrade the events wait for the new version.

> [!WARNING]
> Use a different `workerGroup` for every subscription of your plugin, also across hooks. A duplicate keeps your plugin from starting ([CSP507](/checkstack/developer-guide/reference/boot-rules/#csp507)). The name is persisted: renaming it strands the events that wait for the old one.

`pluginInitialized` and `accessRulesRegistered` are emitted during boot, before `afterPluginsReady`. A subscription made there sees only plugins that are installed later.

To test a listener, boot the plugin with `createTestPlugin` and fire the hook:

```ts
import { createTestPlugin } from "@checkstack/test-utils-backend";

const t = createTestPlugin({ plugin });
await t.boot();
await t.fireHook({ hook: incidentResolvedHook, payload: { incidentId: "i1", systemIds: [] } });
```

## Transactional outbox

A hook declared with `outbox: true` is emitted atomically with the write that causes it. `EventBus.emit` inserts a row into `hook_outbox` (one table in the `public` schema, usable from any plugin's transaction) instead of enqueueing; pass `tx` to write it inside your own transaction:

```ts
await db.transaction(async (tx) => {
  await tx.insert(widgets).values(row);
  await emitResourceLifecycle({
    emitHook: context.emitHook,
    tx,
    event: "created",
    resourceType: widgetResourceTypes.widget,
    ids: [row.id],
  });
});
```

Every pod runs a relay that leases due rows with `FOR UPDATE SKIP LOCKED`, so each row is relayed by one pod at a time, a crashed holder's rows are taken again after the lease, and a failing hand-over (the bus is down) is retried with backoff (1 second doubling to 5 minutes) and never dropped. Dispatched rows are pruned after a day. The relay starts once every plugin's listeners exist. The incident, maintenance window and anomaly hooks below use the same path.

Whether an event is recorded at all is decided by the pod that emits it: it needs a listener for the hook. The pod that relays the row does not need one. It always puts a recorded row on the hook's queue, which hands it to the consumer groups of the whole cluster and holds it while there is none. That way an event is not lost when another pod claims it, for example during a rolling upgrade, and a row is not retried just because a pod has no listener.

## Resource lifecycle contract

Every team-scoped resource type announces `created`, `updated` and `deleted` through three generic core hooks, so a plugin can react to any owner's resources without importing the owner.

```ts
import { coreHooks, emitResourceLifecycle } from "@checkstack/backend-api";
import { incidentResourceTypes } from "@checkstack/incident-common";

// Owner, in the transaction of the write:
await db.transaction(async (tx) => {
  await updateIncident({ tx, incident });
  await emitResourceLifecycle({
    emitHook: context.emitHook,
    tx,
    event: "updated",
    resourceType: incidentResourceTypes.incident,
    ids: [incident.id],
    changedFields: ["status"],
  });
});

// Consumer, durable and once per cluster:
onHook({
  hook: coreHooks.resourceDeleted,
  listener: async ({ resourceType, ids }) => {
    if (resourceType !== incidentResourceTypes.incident) return;
    await removeRowsFor({ ids });
  },
  options: { mode: "work-queue", workerGroup: "my-cleanup", staleAfterSeconds: "never" },
});
```

- Payload: `{ resourceType, ids }` (`resourceType` is the plugin-qualified type the team grants use, such as `catalog.system`; `ids` holds 1 to 1000 ids). `core.resource.updated` adds the optional `changedFields`: top-level field names, absent when unknown.
- Ids only, never record data. A listener re-reads through the owning plugin's API with its own access, so nothing leaks past authorization and fields can be added later without breaking anyone.
- The owner emits from EVERY write path: RPC handlers, bulk operations, GitOps sync, imports, AI and automation actions, background deletions. It emits from the write's own transaction (`tx`), so a rolled-back write announces nothing, and nothing when nothing changed.
- All three events are OUTBOX hooks (`defineHook({ outbox: true })`): `emitHook` records the event in the platform's `hook_outbox` table and a relay hands it to the bus with at-least-once retry. With `tx` an emitter never throws after its write committed, a bus outage never loses an event, and a write that rolls back emits nothing when you pass its transaction (`emitResourceLifecycle({ tx, ... })`). Without `tx` the event is recorded in its own statement right after the write; only a process crash between those two statements can lose it.
- Delivery is at least once and asynchronous (the relay runs every couple of seconds and right after a write). Subscribe in `work-queue` mode so the work runs once per cluster and is retried, and write every listener idempotently: a redelivered id must leave the same result (a search index upsert, a sync that checks the external state first). Ordering across events is not guaranteed; because payloads carry ids only, a listener re-reads the current state, which makes order irrelevant. A plugin that keeps derived state relies on this, so a missed event never silently drifts it.
- Embed widgets are code-registered, so their lifecycle follows the plugin: installing the plugin that registers a widget announces `created`, a change of the widget's surface toggles announces `updated` and uninstalling the plugin announces `deleted` (`resourceType` is the embed widget type).
- `emitResourceLifecycle` collapses duplicate ids, ignores an empty list and splits batches over 1000 ids.
- In this repository, `scripts/resource-lifecycle-emission.test.ts` fails unless the owner of every team-scoped type emits all three events.

## Core hooks

| Hook id | Owner package | Version | Delivery | Payload fields | Fires when |
|---|---|---|---|---|---|
| `core.access-rules.registered` | `@checkstack/backend-api` | 1 | durable | `pluginId`, `accessRules` | Plugin access rules were registered. Legacy id: `core.accessRules.registered`. |
| `core.config.updated` | `@checkstack/backend-api` | 1 | durable | `pluginId`, `key`, `value` | A plugin configuration value was updated. |
| `core.platform.shutdown-started` | `@checkstack/backend-api` | 1 | durable | `reason` | The platform started shutting down. Legacy id: `core.platform.shutdown`. |
| `core.plugin.deregistered` | `@checkstack/backend-api` | 1 | durable | `packageName`, `metadataPluginId`, `hasFrontendRemote` | A plugin was fully removed. |
| `core.plugin.deregistration-requested` | `@checkstack/backend-api` | 1 | durable | `packageName`, `deleteSchema` | A plugin deregistration was requested; every instance cleans up locally. |
| `core.plugin.deregistration-started` | `@checkstack/backend-api` | 1 | instance-local | `packageName`, `metadataPluginId`, `reason` | A plugin started shutting down on this instance (instance-local). Legacy id: `core.plugin.deregistering`. |
| `core.plugin.initialized` | `@checkstack/backend-api` | 1 | durable | `pluginId` | A plugin completed initialization. |
| `core.plugin.installation-requested` | `@checkstack/backend-api` | 1 | durable | `packageName`, `pluginPath` | A plugin installation was requested; every instance loads it. |
| `core.plugin.installation-started` | `@checkstack/backend-api` | 1 | instance-local | `packageName` | A plugin started loading on this instance (instance-local). Legacy id: `core.plugin.installing`. |
| `core.plugin.installed` | `@checkstack/backend-api` | 1 | durable | `packageName`, `version`, `hasFrontendRemote` | A plugin was fully installed and loaded. |
| `core.plugins.settled` | `@checkstack/backend-api` | 1 | instance-local | none | Every plugin finished its post-init setup on this instance (instance-local). Legacy id: `core.plugins.ready`. |
| `core.resource.created` | `@checkstack/backend-api` | 1 | durable (outbox) | `resourceType`, `ids` | A resource was created; ids only, re-read it through the owning plugin. |
| `core.resource.deleted` | `@checkstack/backend-api` | 1 | durable (outbox) | `resourceType`, `ids` | A resource was deleted; remove data that references it by id. |
| `core.resource.updated` | `@checkstack/backend-api` | 1 | durable (outbox) | `resourceType`, `ids`, `changedFields` | A resource was updated; ids (and optionally the changed field names) only. |
| `core.user.deleted` | `@checkstack/backend-api` | 1 | durable (outbox) | `userId` | A user was deleted; remove data that references the user. Legacy id: `auth.user.deleted`. |

Subscribe to an instance-local hook with `options: { mode: "instance-local" }`. With any other mode the listener never runs.

## Domain hooks

The automation trigger column names the trigger (qualified `<pluginId>.<id>`) that rides the hook, where one exists.

| Hook id | Owner package | Version | Delivery | Payload fields | Automation trigger | Fires when |
|---|---|---|---|---|---|---|
| `ai.tool.called` | `@checkstack/ai-backend-api` | 1 | best-effort | `principalKind`, `principalId`, `transport`, `toolName`, `effect`, `status` | none | An AI tool was called. Legacy id: `ai.toolCalled`. |
| `anomaly.anomaly.cleared` | `@checkstack/anomaly-common` | 1 | durable (outbox) | `anomalyId`, `systemId`, `environmentId`, `configurationId`, `signal`, `kind`, `startedAt`, `confirmedAt`, `occurredAt` | `anomaly.cleared` | A confirmed anomaly ended (the signal recovered or it was removed). |
| `anomaly.anomaly.detected` | `@checkstack/anomaly-common` | 1 | durable (outbox) | `anomalyId`, `systemId`, `environmentId`, `configurationId`, `signal`, `kind`, `startedAt`, `confirmedAt`, `occurredAt` | `anomaly.detected` | An anomaly was confirmed on a system's health-check signal. |
| `auth.personal-access-token.changed` | `@checkstack/auth-common` | 1 | durable | `action`, `tokenId`, `userId`, `name`, `prefix`, `expiresAt` | none | A personal access token changed. |
| `auth.team-grants.changed` | `@checkstack/auth-common` | 1 | durable | `teamIds`, `objectType`, `objectIds` | none | Team grants changed. |
| `auth.team.deleted` | `@checkstack/auth-common` | 1 | durable (outbox) | `teamId` | none | A team was deleted. |
| `automation.run.changed` | `@checkstack/automation-backend-api` | 1 | durable | `runId`, `contextKey` | none | An automation run with a context key was created or changed status. Legacy id: `automation.run.announced`. |
| `dependency.impact.propagated` | `@checkstack/dependency-common` | 1 | durable | `sourceSystemId`, `affectedSystems`, `timestamp` | `dependency.impact_propagated` | An upstream system's state change moved the derived state of one or more downstream systems. Legacy id: `dependency.impact_propagated`. |
| `gitops.sync.event-recorded` | `@checkstack/gitops-backend-api` | 1 | best-effort | `kind`, `entityId` | none | A GitOps sync event was recorded. Legacy id: `gitops.sync.eventRecorded`. |
| `gitops.sync.provider-completed` | `@checkstack/gitops-backend-api` | 1 | best-effort | `providerId` | none | A GitOps provider finished a sync run. Legacy id: `gitops.sync.providerCompleted`. |
| `healthcheck.assignment.changed` | `@checkstack/healthcheck-backend-api` | 1 | durable | `systemId`, `configurationId` | none | A health check to system assignment changed. |
| `healthcheck.check.completed` | `@checkstack/healthcheck-backend-api` | 1 | durable | `systemId`, `configurationId`, `status`, `latencyMs`, `result`, `timestamp`, `environmentId` | `healthcheck.numeric_state (threshold gate)` | A health check run completed. |
| `healthcheck.check.failed` | `@checkstack/healthcheck-backend-api` | 1 | durable | `systemId`, `configurationId`, `status`, `latencyMs`, `result`, `timestamp`, `environmentId` | `healthcheck.check_failed` | A health check run completed with a non-healthy status. |
| `incident.incident.created` | `@checkstack/incident-common` | 1 | durable (outbox) | `incidentId`, `systemIds`, `status`, `severity` | none | An incident was opened. |
| `incident.incident.deleted` | `@checkstack/incident-common` | 1 | durable (outbox) | `incidentId`, `systemIds`, `status`, `severity` | none | An incident was deleted. The payload is the incident as it was just before. |
| `incident.incident.resolved` | `@checkstack/incident-common` | 1 | durable (outbox) | `incidentId`, `systemIds`, `status`, `severity` | none | An incident moved to the resolved status. |
| `incident.incident.updated` | `@checkstack/incident-common` | 1 | durable (outbox) | `incidentId`, `systemIds`, `status`, `severity`, `changedFields`, `removedSystemIds` | none | An incident changed without resolving: its fields, systems, health override, timeline or links (a reopen is an update). |
| `maintenance.window.ended` | `@checkstack/maintenance-common` | 1 | durable (outbox) | `maintenanceId`, `systemIds`, `startAt`, `endAt`, `status`, `endedEarly` | `maintenance.window_ended` | A maintenance window ended: its scheduled end, or it was closed, canceled or moved to a later start while running. |
| `maintenance.window.started` | `@checkstack/maintenance-common` | 1 | durable (outbox) | `maintenanceId`, `systemIds`, `startAt`, `endAt`, `status` | `maintenance.window_started` | A maintenance window went in progress (its scheduled start, or a person starting it early). |
| `notification.delivery.failed` | `@checkstack/notification-backend-api` | 1 | best-effort | `notificationId`, `strategyQualifiedId`, `errorMessage`, `failure`, `durationMs`, `timestamp` | `notification.failed` | A notification delivery attempt failed. Legacy id: `notification.failed`. |
| `notification.delivery.succeeded` | `@checkstack/notification-backend-api` | 1 | best-effort | `notificationId`, `strategyQualifiedId`, `durationMs`, `timestamp` | `notification.delivered` | A notification was delivered through a channel. Legacy id: `notification.delivered`. |
| `notification.strategy.config-changed` | `@checkstack/notification-backend-api` | 1 | best-effort | `strategyQualifiedId` | none | A delivery strategy's configuration changed. |
| `oncall.on-call.changed` | `@checkstack/oncall-common` | 1 | durable | `scheduleId`, `scheduleName`, `previousUserIds`, `currentUserIds`, `previousNames`, `currentNames`, `systemIds`, `at` | `oncall.on_call_changed` | Who is on call for a schedule changed (a handoff, an override or an edit). Legacy id: `oncall.on-call-changed`. |
| `oncall.page.acknowledged` | `@checkstack/oncall-common` | 1 | durable | `pageId`, `systemId`, `problemId`, `title`, `userId`, `userName`, `via`, `acknowledgedAt` | `oncall.page_acknowledged` | Somebody acknowledged a page (fires once per page). |
| `oncall.page.declined` | `@checkstack/oncall-common` | 1 | durable | `pageId`, `systemId`, `problemId`, `title`, `userId`, `userName`, `level`, `cycle` | `oncall.page_declined` | Somebody declined a page on a phone call (once per person and level). |
| `oncall.page.escalated` | `@checkstack/oncall-common` | 1 | durable | `pageId`, `systemId`, `problemId`, `title`, `level`, `cycle`, `userIds`, `reason` | `oncall.page_escalated` | A page moved on to a later level or the next pass because nobody answered in time or somebody asked for it in a phone call. |
| `oncall.page.expired` | `@checkstack/oncall-common` | 1 | durable | `pageId`, `systemId`, `problemId`, `title` | `oncall.page_expired` | Nobody answered a page after the last level of the last pass. |
| `oncall.page.opened` | `@checkstack/oncall-common` | 1 | durable | `pageId`, `systemId`, `problemId`, `title`, `source`, `userIds` | `oncall.page_opened` | A page was raised by a problem, a person or an automation. |
| `problems.problem.escalated` | `@checkstack/problems-common` | 1 | durable | `event`, `problemId`, `kindId`, `kindLabel`, `title`, `summary`, `severity`, `state`, `systemId`, `environmentId`, `key`, `href`, `openedAt`, `closedAt`, `flapCount`, `occurrence`, `note` | `automation.problem_escalated` | A problem's `escalated` lifecycle moment (delivered at least once). Subscribers ignore event values they do not know. |
| `problems.problem.flapped` | `@checkstack/problems-common` | 1 | durable | `event`, `problemId`, `kindId`, `kindLabel`, `title`, `summary`, `severity`, `state`, `systemId`, `environmentId`, `key`, `href`, `openedAt`, `closedAt`, `flapCount`, `occurrence`, `note` | `automation.problem_flapping` | A problem's `flapping` lifecycle moment (delivered at least once). Subscribers ignore event values they do not know. Legacy id: `problems.problem.flapping`. |
| `problems.problem.opened` | `@checkstack/problems-common` | 1 | durable | `event`, `problemId`, `kindId`, `kindLabel`, `title`, `summary`, `severity`, `state`, `systemId`, `environmentId`, `key`, `href`, `openedAt`, `closedAt`, `flapCount`, `occurrence`, `note` | `automation.problem_opened` | A problem's `opened` lifecycle moment (delivered at least once). Subscribers ignore event values they do not know. |
| `problems.problem.recovered` | `@checkstack/problems-common` | 1 | durable | `event`, `problemId`, `kindId`, `kindLabel`, `title`, `summary`, `severity`, `state`, `systemId`, `environmentId`, `key`, `href`, `openedAt`, `closedAt`, `flapCount`, `occurrence`, `note` | `automation.problem_recovered` | A problem's `recovered` lifecycle moment (delivered at least once). Subscribers ignore event values they do not know. |
| `problems.problem.resolved` | `@checkstack/problems-common` | 1 | durable | `event`, `problemId`, `kindId`, `kindLabel`, `title`, `summary`, `severity`, `state`, `systemId`, `environmentId`, `key`, `href`, `openedAt`, `closedAt`, `flapCount`, `occurrence`, `note` | `automation.problem_resolved` | A problem's `resolved` lifecycle moment (delivered at least once). Subscribers ignore event values they do not know. Legacy id: `problems.problem.closed`. |
| `problems.problem.unmuted` | `@checkstack/problems-common` | 1 | durable | `event`, `problemId`, `kindId`, `kindLabel`, `title`, `summary`, `severity`, `state`, `systemId`, `environmentId`, `key`, `href`, `openedAt`, `closedAt`, `flapCount`, `occurrence`, `note` | `automation.problem_unmuted` | A problem's `unmuted` lifecycle moment (delivered at least once). Subscribers ignore event values they do not know. |
| `satellite.satellite.removed` | `@checkstack/satellite-common` | 1 | durable | `satelliteId` | none | A satellite was removed. Legacy id: `satellite.removed`. |
| `script-packages.package.changed` | `@checkstack/script-packages-common` | 1 | durable | `lockfileHash` | none | The installed script package set changed. Legacy id: `script-packages.changed`. |
| `script-packages.sandbox-policy.changed` | `@checkstack/script-packages-common` | 1 | durable | `policy` | none | The script sandbox policy changed. Legacy id: `script-sandbox.policy-changed`. |
| `secrets.secret.changed` | `@checkstack/secrets-common` | 1 | durable | `name`, `change` | none | A secret was created, rotated or deleted (the name only, never the value). Legacy id: `secrets.changed`. |
| `slo.achievement.unlocked` | `@checkstack/slo-common` | 1 | durable | `systemId`, `achievement` | `slo.achievement.unlocked` | A system unlocked a new reliability achievement. |
| `slo.weekly-digest.generated` | `@checkstack/slo-common` | 1 | durable | `totalObjectives`, `breachingCount`, `atRiskCount`, `healthyCount`, `topPerformers`, `worstPerformers` | `slo.weekly.digest` | The weekly SLO digest was generated: a summary of objective health across all systems. Legacy id: `slo.weekly.digest`. |
| `statuspage.page.published` | `@checkstack/status-page-backend-api` | 1 | durable | `pageId`, `slug`, `exposedResources`, `publishedBy`, `publishedAt` | none | A status page was published and is now publicly visible. |
| `statuspage.system-references.announced` | `@checkstack/status-page-backend-api` | 1 | durable | `pageId`, `systemIds` | none | A status page write changed which systems the status pages show. Legacy id: `statuspage.systemReferences.announced`. |
| `telemetry.push-token.invalidated` | `@checkstack/telemetry-backend-api` | 1 | durable | `sourceTypeId`, `sourceId`, `tokenHash`, `reason` | none | A push token's cached ingest verdict must be reconverged on every pod (minted or revoked). |
| `triage.system.acknowledged` | `@checkstack/triage-common` | 1 | durable | `systemId`, `userId`, `userName`, `acknowledgedAt`, `source` | none | A system was acknowledged in triage. |
| `voice.call.finished` | `@checkstack/voice-backend-api` | 1 | durable | `callId`, `notificationId`, `providerId`, `outcome`, `status`, `detail`, `willRetry` | none | A voice call finished, with its outcome and final status. |
| `voice.speech-library.changed` | `@checkstack/voice-backend-api` | 1 | durable | `originPodId` | none | An administrator changed the speech library; every pod reconciles its speech engines. Legacy id: `voice.speechLibrary.changed`. |

> [!NOTE]
> `problems.problem.resolved` (formerly `problems.problem.closed`; the old id stays a `legacyIds` entry so queued deliveries drain) is the moment a problem is resolved (it stayed healthy for its recovery time). Its automation trigger is `automation.problem_resolved`; stored automations were migrated from `automation.problem_closed` and the old trigger id stays an alias. `incident.incident.created|updated|resolved|deleted` replaced `incident.lifecycle.changed`; deliveries queued under the old id at upgrade time are not drained because the consumers reconcile idempotently.

## Internal hooks

These are plumbing inside one plugin, not a plugin contract; they may change without notice. They follow the naming rule too.

- `auth.config.reload-requested` (`@checkstack/auth-backend`): An auth config reload was requested.
- `automation.entity.changed` (`@checkstack/automation-backend`): Internal: a reactive entity changed; routed by the engine, not for plugin subscribers (use onEntityChanged).
- `automation.target.membership-changed` (`@checkstack/automation-backend`): Internal: the systems a target dimension selects changed (work-queue, once per cluster).
- `integration-jira.issue.changed` (`@checkstack/integration-jira-backend`): The poller observed a change of a watched Jira issue.
- `logstream.patterns.changed` (`@checkstack/logstream-backend`): A user pattern was created, removed, hidden or muted; every pod syncs its in-memory pattern tree.
- `satellite.access.revoked` (`@checkstack/satellite-backend`): A satellite's token stopped counting; pods close its connections.
- `satellite.capability-config.changed` (`@checkstack/satellite-backend`): A capability's config changed; pods push it to connected satellites.
- `satellite.test-run.requested` (`@checkstack/satellite-backend`): A pod asked for an ad-hoc test run on a satellite.
- `signal.broadcast.requested` (`@checkstack/signal-backend`): A realtime broadcast was requested; every pod fans it out.
- `signal.user-signal.requested` (`@checkstack/signal-backend`): A realtime per-user signal was requested; every pod fans it out.
- `telemetry.source.reconcile-requested` (`@checkstack/telemetry-backend`): A telemetry source was created, updated or deleted; every pod reconciles the runtime it holds for it.

## Test your hooks

`createTestPlugin` runs your listeners and records what you emit:

```ts
import { coreHooks } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { createTestPlugin } from "@checkstack/test-utils-backend";

const t = createTestPlugin({ plugin });
await t.boot();
await t.fireHook({
  hook: coreHooks.resourceDeleted,
  payload: { resourceType: catalogResourceTypes.system, ids: ["system-1"] },
});

t.emittedHooks; // what `afterPluginsReady` emitted: { hook, payload }[]
```

`fireHook` only delivers to a listener that subscribed to that hook, so assert the effect of the listener. To see what a handler emits, pass your own `emitHook` to `createMockRpcContext`. See [Backend utilities](/checkstack/developer-guide/testing/backend-utilities/).
