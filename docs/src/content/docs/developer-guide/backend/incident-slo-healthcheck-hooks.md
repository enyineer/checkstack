---
title: "Incident, SLO and health-check hooks"
description: "The incident.incident.* hooks, the SLO hooks, and the core.resource.* announcements for incidents, SLOs and health-check configurations."
---

Incidents, SLO objectives and health-check configurations announce every write, so another plugin can react without knowing the owner. Each write records its event in the same database transaction as the write (an outbox event, relayed with at-least-once delivery), so a write that rolls back announces nothing, a committed write is never lost to a crash, and nothing is announced when nothing changed (a delete of an unknown id, an update that left every field as it was).

## Generic lifecycle announcements

All three types announce through `emitResourceLifecycle` from `@checkstack/backend-api`, which emits `core.resource.created`, `core.resource.updated` or `core.resource.deleted` with the payload `{ resourceType, ids, changedFields? }`. The payload carries ids only. Filter on the owner's exported constant.

```ts
import { coreHooks } from "@checkstack/backend-api";
import { incidentResourceTypes } from "@checkstack/incident-common";

// `onHook` comes from `registerInit`'s afterPluginsReady.
onHook({
  hook: coreHooks.resourceDeleted,
  listener: async ({ resourceType, ids }) => {
    if (resourceType !== incidentResourceTypes.incident) return;
    // clean up what you keep for these incident ids
  },
  options: { mode: "work-queue", workerGroup: "my-incident-cleanup", staleAfterSeconds: "never" },
});
```

| Resource type | Event | When | `changedFields` |
| --- | --- | --- | --- |
| `incident.incident` | `created` | An incident was opened (RPC, the `incident.create` action, the auto-incident dedupe path). A reused open incident announces nothing. | |
| `incident.incident` | `updated` | A field, the affected systems or the health override changed, a timeline update was posted, edited or deleted, a link was added, changed or removed, problems were linked, a system was deleted from the catalog, or the incident was resolved. | any of `title`, `description`, `severity`, `status`, `systemIds`, `suppressNotifications`, `healthOverride`, plus `updates` and `links` |
| `incident.incident` | `deleted` | An incident was deleted (single and bulk). | |
| `slo.slo` | `created`, `updated`, `deleted` | An objective was created, edited or deleted through RPC, the GitOps `SLO` kind or the AI tools (one shared write path), or deleted with its system. | the fields that changed (`target`, `windowDays`, `dependencyExclusion`, `excludedDependencyIds`, `excludeMaintenanceWindows`, `burnRateThresholds`, `healthCheckConfigurationId`, `systemId`) |
| `healthcheck.healthcheck` | `created` | A configuration was created (RPC, GitOps, create-and-assign). | |
| `healthcheck.healthcheck` | `updated` | A configuration changed, was paused or resumed (`paused`), gained or lost a system assignment (`assignments`), had a satellite scrubbed from its defaults or assignments, or had inline secrets moved into the secret store at boot. | `name`, `strategyId`, `intervalSeconds`, `config`, `collectors`, `assignmentDefaults`, `paused`, `assignments` |
| `healthcheck.healthcheck` | `deleted` | A configuration was deleted. | |

A sub-entity is never its own resource type: an incident update or link, or a health-check assignment, is an `updated` of its parent.

## Incident hooks

The four incident hooks are declared in `@checkstack/incident-common` as `incidentHooks`. They carry ids and key facts only (never the title, timeline or links); re-read the incident through `IncidentApi` for more. Each is `version: 1` and an outbox hook: the event is recorded in the write's transaction and delivered at least once after it commits, so listeners must be idempotent.

| Hook id | Fires when |
| --- | --- |
| `incident.incident.created` | An incident was opened. |
| `incident.incident.updated` | An incident changed without resolving (including a reopen, a health override change and a timeline or link edit). |
| `incident.incident.resolved` | An incident moved to the `resolved` status: the resolve RPC, bulk resolve, a status-changing timeline update, and the `incident.resolve` and `incident.update_status` actions. |
| `incident.incident.deleted` | An incident was deleted. The payload is the incident as it was just before. |

```ts
import { z } from "zod";
import { incidentHooks, incidentCreatedPayloadSchema } from "@checkstack/incident-common";

// z.infer<typeof incidentCreatedPayloadSchema>:
// { incidentId: string; systemIds: string[]; status: IncidentStatus; severity: IncidentSeverity }
// `incident.incident.updated` also carries `changedFields?: string[]`.

onHook({
  hook: incidentHooks.resolved,
  listener: async ({ incidentId, systemIds }) => {
    // reconcile whatever depends on these systems
  },
  options: { mode: "work-queue", workerGroup: "my-incident-resolved", staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS },
});
```

A transition to `resolved` announces `incident.incident.resolved` and `core.resource.updated` (with `status` in `changedFields`); it does not also announce `incident.incident.updated`. Use `work-queue` delivery and a worker group per hook (a group is unique within a plugin).

### Automation triggers

The reactive `incident` entity already declares the `incident.created`, `incident.updated` and `incident.resolved` automation triggers, fired from its state changes. They are the automation surface for the same moments, so no second set of triggers is registered from the hooks; the entity triggers stay the source for automations. There is no `incident.deleted` trigger: react to the hook from a plugin, or use the `core.resource.deleted` hook.

## SLO hooks

The two public SLO hooks are declared in `@checkstack/slo-common` as `sloHooks`. Both are registered as automation triggers (`slo.achievement.unlocked` and `slo.weekly.digest`).

| Hook id | Payload | Fires when |
| --- | --- | --- |
| `slo.achievement.unlocked` | `{ systemId, achievement }` | A system unlocks a new reliability achievement, evaluated when the system recovers. |
| `slo.weekly-digest.generated` | the digest: objective counts and the top and worst performers | The Monday digest job produced the weekly digest. |

## Health-check configuration hooks

Health-check configurations announce only through `core.resource.*` (see the table above). Every write goes through `config-mutations.ts`, which the RPC router, the GitOps `Healthcheck` kind and its `System.healthchecks` extension share, so the paths cannot drift. The per-run hooks (`healthcheck.check.failed` and the others) are separate; see [Hooks](/checkstack/developer-guide/backend/hooks/).

## Test a subscriber

`fireHook` of `createTestPlugin` hands an event to your listener:

```ts
import { incidentHooks } from "@checkstack/incident-common";
import { createTestPlugin } from "@checkstack/test-utils-backend";

const t = createTestPlugin({ plugin });
await t.boot();
await t.fireHook({
  hook: incidentHooks.resolved,
  payload: { incidentId: "incident-1", systemIds: ["system-1"], status: "resolved", severity: "major" },
});
```

Delivery is at least once, so fire the event twice and assert that the second run changes nothing. See [Backend utilities](/checkstack/developer-guide/testing/backend-utilities/).
