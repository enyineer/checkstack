---
title: "Entity state machine"
description: Expose your plugin's state as a reactive entity with defineEntity, subscribe to changes across plugins and declare entity-driven triggers.
---

The entity state machine is the framework primitive every plugin uses to make its domain state reactive. `defineEntity` is a reactive WRAPPER: it owns NO current-state storage of its own. Each plugin keeps its state where it already lives (its own table, or a value computed from its tables) and supplies a `read` accessor; every reactive-state write goes through the single `handle.mutate` entry point, which snapshots the previous state via `read`, runs the plugin's own write, and records the change. One `defineEntity` declaration replaces an ad-hoc change hook, a current-state query helper, and the since/duration bookkeeping that domains used to reimplement on their own - without duplicating the state itself. The automation engine consumes the resulting reactive surface for trigger routing, condition scope, and reactive waits, so state declared this way is automatically visible to automations and state declared off-pattern is structurally invisible to them. This page is the plugin-author guide; for the queue/wake machinery the change events drive, see [the reactive dispatch pipeline](/checkstack/developer-guide/backend/automations/reactive-dispatch/).

## Design principle: no state duplication

The framework NEVER owns a plugin's current state. There is no framework-managed mirror table that domains copy their state into. Instead:

- The plugin owns its current state - in its own durable table, or a value computed on the fly from its own durable tables. It exposes that state through a required batched `read` accessor. EVERY kind is plugin-backed: there is no framework-owned current-state storage and no "homeless" kind that falls back to a generic framework table.
- The framework owns only the change HISTORY. For every kind, on every real change, it appends field-level rows to its own `entity_transitions` table. This history is always platform-kept, so even a compute-on-read kind like `health` gets durable transition history.
- All reactive-state writes go through one driven entry point - `handle.mutate({ id, apply })`. The handle snapshots `prev` via `read` before the write, runs the plugin's `apply` (the real write against the plugin's own storage), then diffs and records the transition.

A kind's `read` resolves one of two ways, both plugin-backed:

- **Plugin-table-backed** - the reactive subset is projected straight off the plugin's own table(s). Incident, maintenance, catalog (system + group), dependency and anomaly all read this way.
- **Compute-on-read** - the reactive subset has no stored status row at all; it is derived on demand from the plugin's own durable data. The per-system `health` aggregate and `satellite-connection` (status computed from `last_heartbeat_at`) compute this way, so there is no second materialized copy to drift from the source or get stuck after a pod crash. The `slo` view reads its streak tables plus a published budget (see below).

## When to use defineEntity vs the escape hatch

Default to `defineEntity` for anything that is genuinely mutable domain state an operator might want to react to: an incident's status, a maintenance window, a system's aggregate health, a dependency edge, a satellite's connection, an SLO budget. The reactive path is the path of least resistance and the only one automations can see.

Reach for the escape hatch (`declareNonReactiveState`) only for data that looks like state but intentionally is not a reactive entity. There are four allowed reasons:

- `raw-sample` - high-frequency, high-cardinality samples (e.g. individual `health_check_runs`). The aggregate is the entity; a firehose of raw rows would melt the wake-index. Raw samples can still be a `numeric_state` wake source without being an entity.
- `sensitive` - secret values, which must never enter reactive scope or change events. The metadata may be an entity; the value is excluded.
- `externally-owned` - state we cannot observe without polling (a live Jira issue status). Model the artifact you created, not a pretend-live entity.
- `bookkeeping` - internal operational data: cursors, caches, heartbeat timestamps (e.g. `satellites.lastHeartbeatAt`, the dependency propagation cursor).

```ts
import { entityExtensionPoint } from "@checkstack/automation-backend-api";

const entity = env.getExtensionPoint(entityExtensionPoint);
entity.declareNonReactiveState({
  table: "health_check_runs",
  reason: "raw-sample",
  note: "Aggregate health is the entity; raw runs are a numeric_state wake source only.",
});
```

> [!NOTE]
> The declaration is consumed by the `no-unmanaged-entity-state` lint rule, which flags `defineHook`-based change-ish emits and direct writes to a migrated domain's former state column. Declaring the table suppresses the false positive. The lint rule informs at the project's chosen severity; it is not escalated to an error.

## Defining an entity

Declare the entity type once with `defineEntityType({ kind, state })`: a globally-unique, branded `kind` (`entityKind("incident")`) and a zod object describing the reactive state. Then resolve the `automation.entity` extension point and call `defineEntity` with that type and the required `read` accessor that points at wherever the plugin already keeps that state. The zod schema is the single source of truth for typing, validation, scope projection, and the change-event shape, so it MUST be a `z.object`. The call returns a typed `EntityHandle` you keep on your service and mutate through.

```ts
import { z } from "zod";
import { entityKind } from "@checkstack/common";
import {
  defineEntityType,
  entityExtensionPoint,
  type EntityHandle,
} from "@checkstack/automation-backend-api";

export const INCIDENT_ENTITY_KIND = entityKind("incident");

export const IncidentEntityStateSchema = z.object({
  status: z.enum(["open", "acknowledged", "resolved"]),
  severity: z.enum(["minor", "major", "critical"]),
  systemIds: z.array(z.string()),
});
export type IncidentEntityState = z.infer<typeof IncidentEntityStateSchema>;

/** Kind + state schema: triggers and outcomes bind to this same object. */
export const incidentEntityType = defineEntityType({
  kind: INCIDENT_ENTITY_KIND,
  state: IncidentEntityStateSchema,
  readRequires: ({ id, state, deleted }) =>
    deleted
      ? [{ rule: catalogAccess.system.read, ids: state.systemIds }]
      : [{ rule: incidentAccess.incident.read, ids: [id] }],
});

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      schema,
      deps: {},
      init: async ({ database }) => {
        const incidentService = new IncidentService(database);
        const entity = env.getExtensionPoint(entityExtensionPoint);
        const incidentEntity: EntityHandle<IncidentEntityState> = entity.defineEntity({
          ...incidentEntityType,
          // PLUGIN-BACKED: read straight from the incident service's own tables.
          // There is no framework copy of this state.
          read: (ids) => incidentService.getManyEntityStates(ids),
        });
        incidentService.useEntity(incidentEntity);
      },
    });
  },
});
```

Call `defineEntity` from `init`, once your service and database exist. `env.getExtensionPoint` is not available in `register`. Keep the returned handle on your service and call it from every site that changes your state. Load order does not matter: a call is buffered until the automation plugin offers the extension point.

A malformed registration hard-fails the loader at startup: a non-`z.object` state, a missing or duplicate `kind`, or a missing / non-function `read`.

### Who may read an entity

`readRequires({ id, state, deleted })` says what a service account needs to read one entity: a list of rules with the ids they apply to, each met by the global rule or a team role. The engine asks it before a change starts or resumes a run, and before a condition or a run's scope shows the entity's state. Declare it for every kind. An entity of a kind without it is unknown to conditions and scopes.

`deleted` is true for the change that removed the entity: `state` is then its last state. Name something that still exists, such as the systems it was about.

### The handle

`EntityHandle<TState>` is the only typed path to reactive state. All writes go through `mutate` / `remove`; there is no `set` / `patch`:

```ts
interface EntityHandle<TState extends Record<string, unknown>> {
  readonly kind: string;
  mutate(input: {
    id: string;
    opts?: EntityMutationOpts;
    apply: () => Promise<TState>;
  }): Promise<TState>;
  remove(input: {
    id: string;
    opts?: EntityMutationOpts;
    apply: () => Promise<void>;
  }): Promise<void>;
  get(id: string): Promise<TState | undefined>;
  getMany(ids: ReadonlyArray<string>): Promise<Record<string, TState>>;
  inStateSince(args: { id: string; field: keyof TState & string }): Promise<Date | null>;
  inStateForMs(args: { id: string; field: keyof TState & string }): Promise<number>;
  transitionCount(args: { id: string; field: keyof TState & string; windowMs: number }): Promise<number>;
}
```

- `mutate` is the single driven write. It snapshots `prev` via the kind's `read` accessor BEFORE the write, runs your `apply` (the REAL write against your own storage, committed in your own transaction, returning the resulting state as `next`), then validates `next` against the kind's zod object, structurally diffs `prev` against `next`, appends the field-level transition rows, and emits a single change event - all only on a real diff. An unchanged write is a no-op (no event, no wake, no transition row). A throwing `apply` records nothing and emits nothing: the plugin write is the source of truth.
- `remove` is the tombstone counterpart. Its `apply` performs the plugin's delete and returns void; the handle records the tombstone transition and emits a tombstone change event (`next === null`).
- `get` / `getMany` route to your `read` accessor; they are also the resolvers the engine uses for scope pre-resolution and wake re-evaluation.
- `inStateSince` / `inStateForMs` / `transitionCount` read the per-field transition log, generalizing the health-transition log to any entity.

`EntityMutationOpts` carries the mutating `actor` (defaults to the system actor; travels on the change event so automations read `trigger.actor`) and an optional `runId`. When the mutation originates inside a dispatch run, pass `runId` so the recorded `prev` / `next` are run through the run-secret mask - secret values must never enter reactive scope or change events.

A typical `mutate` call wraps the plugin's own write:

```ts
// Inside the incident service, after computing the new state:
await handle.mutate({
  id: incidentId,
  // `apply` does the REAL incidents/junction write in the plugin's own tx and
  // returns the resulting reactive subset. The framework snapshots `prev` via
  // `read`, diffs, records the transition, and emits the change.
  apply: async () => {
    const incident = await persistIncident(incidentId, input);
    return {
      status: incident.status,
      severity: incident.severity,
      systemIds: incident.systemIds,
    };
  },
});
```

> [!IMPORTANT]
> The plugin write is authoritative. A plugin-backed kind keeps its state in its own schema, behind its own database client - a different client than the framework's `entity_transitions`. The two cannot share one transaction, so `apply` runs and commits first, and the transition log is appended afterwards in the framework's own transaction. If that append fails after a committed plugin write, the plugin state is still correct and only one history row is missing (a gap, never a corruption). This decoupling is deliberate: a plugin platform must not couple a plugin's storage to a framework-internal table's transaction.

### Compute-on-read kinds

A kind whose reactive subset has no stored row of its own - it is derivable from the plugin's own durable data - computes it on read instead of materializing a copy. The `read` accessor recomputes the view from the same tables the rest of the plugin already reads; `handle.mutate` snapshots `prev` through that same `read` before the write, so a real change still produces exactly one correct `ENTITY_CHANGED`.

The per-system `health` aggregate is the canonical example. It has no domain table and no framework storage; its `read` derives `{ status, healthyChecks, totalChecks }` on demand from `health_check_runs` (via `getSystemHealthStatus`), gated on the system having at least one enabled check association. A system with an enabled check but no runs yet resolves to the same default-`healthy` baseline the executor reads, so a first-ever run that comes up unhealthy is a real `healthy -> degraded` diff (not a suppressed create):

```ts
import { z } from "zod";
import { entityExtensionPoint, type EntityRead } from "@checkstack/automation-backend-api";

const HealthEntityStateSchema = z.object({
  status: HealthCheckStatusSchema,
  healthyChecks: z.number().int().nonnegative(),
  totalChecks: z.number().int().nonnegative(),
});

// COMPUTE-ON-READ: no stored row. Derive the view from the durable
// health_check_runs the rest of the plugin reads. The entity resolves iff the
// system has at least one ENABLED check association; a run-less system with an
// enabled check resolves to the default-`healthy` baseline (the executor's
// pre-run state), so a first-ever unhealthy run is a real healthy -> degraded
// diff rather than a suppressed create.
const read: EntityRead<HealthEntityState> = async (ids) => {
  const out: Record<string, HealthEntityState> = {};
  await Promise.all(ids.map(async (systemId) => {
    const overview = await service.getSystemHealthStatus(systemId);
    // No enabled check associations => no health entity for this system.
    if (overview.checkStatuses.length === 0) return;
    out[systemId] = {
      status: overview.status,
      healthyChecks: overview.checkStatuses.filter((c) => c.status === "healthy").length,
      totalChecks: overview.checkStatuses.length,
    };
  }));
  return out;
};

const handle = entity.defineEntity({
  ...healthEntity, // defineEntityType({ kind: HEALTH_ENTITY_KIND, state: HealthEntityStateSchema })
  read,
});

// At every evaluation-write site, `apply` does the REAL durable write (insert
// the run + bump the aggregate) and returns the freshly-computed view. The
// framework snapshots `prev` via `read` BEFORE the run is persisted, so the
// diff and the emitted change are correct.
await handle.mutate({
  id: systemId,
  apply: async () => {
    await persistRunAndAggregate(systemId, result);
    return (await read([systemId]))[systemId]!;
  },
});
```

> [!IMPORTANT]
> A COMPUTE-ON-READ kind whose state can be evaluated by more than one pod at once must serialize the snapshot-`prev` + `apply` + diff + emit per entity id. Without a lock, two concurrent evaluations of one id both snapshot the same `prev`, both write, and both diff the same transition - emitting two `ENTITY_CHANGED` (and two transition rows) for one logical change. The `health` kind wraps each system's `handle.mutate` in a transaction-scoped advisory lock keyed `health:<systemId>` (`withXactLock` from `@checkstack/backend-api`), so concurrent per-config jobs across pods (or at-least-once redelivery) collapse to exactly one emit.

The `slo` entity is the exception that publishes a derived value. The live budget is a function of the clock (an open downtime consumes it every minute), so a compute-on-read `read` would snapshot `prev` and `next` at the same instant and never see a crossing. Its `read` therefore reports the PUBLISHED budget from `slo_budget_evaluations` (one row per objective, falling back to the live computation for an objective never evaluated). Every evaluation computes the live budget first, outside any lock because it issues RPCs (health, maintenance windows), then publishes it through `handle.mutate` inside a per-objective `pg_advisory_xact_lock` (`slo.entity:<objectiveId>`), so two concurrent evaluations emit one transition. Evaluations run on every downtime write (open, close, upstream split) through the engine's budget writer, after an objective is created or edited, in the daily snapshot, and in the `open-downtime-budget` job, which re-evaluates every objective with an open downtime event or a used-up budget every 5 minutes (once per tick cluster-wide). A publish never replaces a newer evaluation.

### A reactive subset of a busy table: `anomaly`

The `anomaly` kind has one entity per row of the anomaly plugin's `anomalies` table (id = the row uuid). Its `read` projects a small subset off the row: `systemId`, `environmentId`, `configurationId`, `signal` (the result field), `kind` (`spike` / `drift`), `state` (`suspicious` / `anomaly` / `recovered`), `active` (open and not suppressed), `suppressed`, `severity` (`suspicious` until confirmed, then `confirmed`), `startedAt` and `confirmedAt`.

The detectors update the row on every health-check run (observed value, deviation, suspicious run count, the rolling self-resolution window). Those fields are deliberately NOT in the reactive subset, and the writes that touch only them stay plain table writes, so the transition log is not flooded with per-run noise. Every write that changes the subset goes through an `AnomalyEntityWriter`: creating a row (the id is generated before the insert so the handle knows it), confirming, recovering, suppressing / unsuppressing (`handle.mutate`), and deleting a cleared suspicion (`handle.remove`). The writer is fail-soft after the table write commits, so a reactivity failure never breaks detection.

```ts
const handle = entity.defineEntity({
  ...anomalyEntity, // defineEntityType({ kind: entityKind("anomaly"), state: AnomalyEntityStateSchema })
  read: (ids) => readAnomalyEntityStates({ db, ids }),
});

await entityWriter.write({
  id: anomaly.id,
  apply: () => db.update(anomalies).set({ state: "anomaly", confirmedAt: new Date() })
    .where(eq(anomalies.id, anomaly.id)),
});
```

### Compute-on-read status with a pod-local live socket

A kind can compute its status on read AND still keep some genuinely pod-local infrastructure - as long as that infrastructure is never the queryable source of truth. The `satellite-connection` entity is the canonical example. Its `status` is COMPUTED on read from the single durable liveness column `satellites.last_heartbeat_at` (via the same `computeStatus(lastHeartbeatAt)` the admin list uses), so it is globally consistent from any pod AND self-heals: a row left marked `connected` by a crashed pod reads `offline` once its heartbeat ages past the threshold, with no stored status copy that could get stuck `online`. The only extra durable column is `last_connection_event` (the deriver's `connected` / `disconnected` / `heartbeat_lost` discriminator); `lastSeenAt` is derived from `last_heartbeat_at`:

```ts
const read: EntityRead<SatelliteConnectionState> = (ids) =>
  service.getManyConnectionStates(ids); // computes status from last_heartbeat_at

const handle = entity.defineEntity({
  ...satelliteConnectionEntity, // defineEntityType({ kind, state: satelliteConnectionStateSchema })
  read,
});

// Each lifecycle edge writes the durable liveness inputs through `apply`:
//  - connect:    last_heartbeat_at = now,  last_connection_event = "connected"
//  - disconnect: last_heartbeat_at = null, last_connection_event = "disconnected"
//  - heartbeat-lost (the monitor, from ANY pod): flips ONLY the event to
//    "heartbeat_lost" - idempotent, since once flipped re-runs are no-ops.
await handle.mutate({
  id: satelliteId,
  apply: () => service.applyConnectionState({ satelliteId, lastEvent, lastHeartbeatAt }),
});
```

The heartbeat monitor detects the online->offline edge from DURABLE state alone - it reads every satellite's `(last_heartbeat_at, last_connection_event)`, computes status, and fires `heartbeat_lost` for any that is `offline` while still marked `connected`. This works on whichever pod claims the check job, with NO pod-local baseline. The in-process WebSocket registry still exists, but ONLY as the pod-local live-socket map used to route messages to a connection physically held by THIS pod; it is never read as the entity's state. Mark it `declareNonReactiveState({ reason: "bookkeeping" })`. This is exactly the distinction the [horizontal-scale rule](#horizontal-scale) draws: the durable, computed-on-read status is the entity, the socket map is pod-local bookkeeping.

## Horizontal scale

The platform runs as N pods sharing one database, so a reactive entity's current state MUST be globally readable. Scope enrichment and `wait_until` re-evaluation run on whichever pod claims the dispatch/wake job, so a `read` that resolves from process-local memory returns a value written on pod A as invisible to pod B - the automation then reads stale or empty state. This is a real bug even when the single-process test suite passes (a value written in one process is trivially visible to the same process).

The rule, the guard, and the test:

- **Rule.** A reactive entity's `read` MUST resolve from shared, durable storage (the plugin's own Postgres tables, or a derivation of them), never from process-local memory. In-memory is allowed only for genuinely pod-local infrastructure that is never the queryable source of truth (a live-socket registry), marked `declareNonReactiveState`.
- **Lint.** The `checkstack/no-pod-local-entity-state` ESLint rule (`@checkstack/eslint-plugin`) checks the `defineEntity({ read })` boundary: it flags a `read` that reads a `Map`/`Set` or calls `.get`/`.has` on an in-memory structure, and warns (`needsAssertion`) when it cannot confirm durability so the author asserts it with a reason. It is a warning.
- **Integration test.** In the Checkstack repository, `cross-pod-read-consistency.it.test.ts` proves it. It models two pods as two registries over two connections pointed at the same database, and asserts a write driven on pod A is visible to pod B's `read` for a durable kind (with a pod-local kind as a negative control that proves the test has teeth).

> [!IMPORTANT]
> Working triggers do NOT prove the read path is scale-correct. Entity change events propagate cluster-wide via the event bus, so `onEntityChanged` consumers and trigger routing fire correctly even when the current-state read is pod-local and broken. Verify the read path separately.

## Cross-plugin change subscriptions

To react to ANOTHER domain's entity changes, use `onEntityChanged` from the same extension point. The internal `ENTITY_CHANGED` hook is deliberately unexported, so `defineEntity` stays the only typed path that emits a change and `onEntityChanged` is the typed, validated path that consumes one. The handler receives the validated `{ kind, id, prev, next, delta, changedFields, actor, occurredAt }`.

```ts
import { entityExtensionPoint } from "@checkstack/automation-backend-api";
import { CATALOG_SYSTEM_ENTITY_KIND } from "@checkstack/catalog-backend-api";

const entity = env.getExtensionPoint(entityExtensionPoint);

// Refresh the copy of the system's name when a catalog system changes.
entity.onEntityChanged({
  kind: CATALOG_SYSTEM_ENTITY_KIND,
  handler: async (change) => {
    if (change.next === null) return; // deleted, see below
    await service.refreshSystemName({ systemId: change.id });
  },
  delivery: { mode: "work-queue", workerGroup: "system-name", staleAfterSeconds: "never" },
});
```

### Cleaning up when a catalog system is deleted

A system id is stored as bare text by every plugin that references it (a plugin cannot take a foreign key into the catalog's Postgres schema), so deleting a system cascades into nothing on its own. Each plugin that persists a system id MUST subscribe to the durable, typed `core.resource.deleted` hook (`coreHooks.resourceDeleted` from `@checkstack/backend-api`, payload `{ resourceType, ids }`) in `work-queue` mode, and remove its own records. A domain plugin uses `onCatalogResourceDeleted` from `@checkstack/catalog-backend-api`, which is that subscription for one catalog type. The catalog emits it for a deleted system (`catalog.system`), group (`catalog.group`) and environment (`catalog.environment`); a domain consumer filters on `catalogResourceTypes` from `catalog-common`, a platform consumer removes whatever it stores for the ids and imports no catalog package. The catalog emits them from its single write service (`createCatalogWriteService`), in the transaction of the delete and only for rows that existed, so every deletion path (admin API, GitOps, automation) is covered and each delete announces once, and a subscription made with `onHook` is unsubscribed when your plugin is uninstalled.

```ts
import { onCatalogResourceDeleted } from "@checkstack/catalog-backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";

// In `afterPluginsReady`.
onCatalogResourceDeleted({
  onHook,
  resourceType: catalogResourceTypes.system,
  workerGroup: "dependency-system-cleanup",
  handler: async ({ id }) => service.removeSystemDependencies(id),
});
```

> [!WARNING]
> Do not clean up on the tombstone of the `catalog-system` entity. It is sent after the delete committed and is lost when the process stops in between, which leaves your records behind for good.

| Plugin | What it removes when the system is deleted |
| --- | --- |
| incident | the system from the incident's targets (the incident stays) |
| maintenance | the system from the window's targets (the window stays) |
| dependency, slo, healthcheck, dashboards | their edges, objectives, assignments and system dashboards |
| logstream, metricstream, tracestream | the stream-to-system links |
| anomaly | anomalies, baselines, per-assignment overrides and notification mutes |
| problems, triage | problems, acknowledgements and snoozes |
| ai | the system-scoped memories of the system (a memory has one system, so the whole row goes) |
| status-page | the id leaves every email subscriber's system filter, and a subscriber whose filter named only that system is removed (see [Anonymous email subscriptions](/checkstack/developer-guide/architecture/status-pages/)) |

In the Checkstack repository, `scripts/system-deleted-cleanup.test.ts` enumerates every backend schema with a `system_id` column and fails when a plugin is neither handled nor exempt with a written reason. In your own plugin, cover the cleanup with a test that fires `coreHooks.resourceDeleted`. Each plugin that adds the cleanup also ships a forward-only migration that removes the references accumulated before it existed (guarded by `to_regclass` on the catalog table, so it is a no-op without it).

### Delivery semantics

Pick the delivery mode by what the handler does:

- `broadcast` - every instance's handler runs for every change. Correct for reactors that maintain per-instance state: an in-memory cache to invalidate, a local fan-out, a websocket push.
- `work-queue` - exactly one instance in the cluster runs the handler per change (load-balanced, retried). Correct for side-effecting work that must happen once per change: writing a derived row, enqueuing a notification, cleaning up associations. Requires a `workerGroup` so distinct subscribers do not share a claim.

> [!NOTE]
> `delivery` is required. With one instance both modes look the same; the wrong one shows only with several: a `broadcast` runs a write N times, a `work-queue` leaves the state of all other processes stale.

Subscribe from `init`; the hook is wired once automation-backend is ready.

## Entity-driven triggers

A reactive entity already knows when it changes, so the domain declares WHICH changes are automation triggers once, as data on the entity. Declare the entity's kind and state schema once with `defineEntityType`; `defineEntity`, `defineEntityTrigger` and `defineOutcome` all bind to that one object, so every callback is typed from the state schema. `defineEntity` takes `triggers` (built with `defineEntityTrigger`) and an optional kind-level `toPayload` mapper. The extension point registers each trigger in the trigger registry, qualified with your plugin id (`incident` + `created` becomes `incident.created`), and Stage-1 routing derives the fired trigger ids by evaluating each trigger's `when` against the change. There is no second place to keep a trigger definition, a deriver and an event id constant in step.

```ts
import { z } from "zod";
import {
  defineEntityTrigger,
  defineEntityType,
  entityExtensionPoint,
  type EntityChangeOf,
} from "@checkstack/automation-backend-api";

export const incidentEntity = defineEntityType({
  kind: INCIDENT_ENTITY_KIND, // a branded EntityKind: entityKind("incident")
  state: IncidentEntityStateSchema,
});
type IncidentEntityState = z.infer<typeof IncidentEntityStateSchema>;

/** One typed mapper from a change to the domain payload. */
export function incidentChangeToPayload(changed: EntityChangeOf<IncidentEntityState>) {
  const state = changed.next ?? changed.prev; // a tombstone describes the incident as it was
  return {
    incidentId: changed.id,
    systemIds: state?.systemIds ?? [],
    severity: state?.severity,
    status: state?.status,
  };
}

const incidentCreatedTrigger = defineEntityTrigger({
  entity: incidentEntity,
  id: "created", // qualified to `incident.created`
  label: "Incident created",
  description: "Fires when an incident is opened.",
  category: "Incidents",
  payloadSchema: z.object({
    incidentId: z.string(),
    severity: z.string().optional(),
  }),
  // Its return type must fit payloadSchema. May be async, for example to add a name.
  toPayload: incidentChangeToPayload,
  // Pure and synchronous. `prev === null` is a create, `next === null` a tombstone.
  when: (changed) => changed.prev === null && changed.next !== null,
});

const incidentResolvedTrigger = defineEntityTrigger({
  entity: incidentEntity,
  id: "resolved",
  label: "Incident resolved",
  description: "Fires when an incident moves to resolved.",
  category: "Incidents",
  payloadSchema: z.object({ incidentId: z.string() }),
  toPayload: incidentChangeToPayload,
  // `prev` / `next` are typed from the state schema: a typo is a compile error.
  when: (changed) =>
    changed.next?.status === "resolved" && changed.prev?.status !== "resolved",
});

const entity = env.getExtensionPoint(entityExtensionPoint);
entity.defineEntity({
  ...incidentEntity,
  read: (ids) => incidentService.getManyEntityStates(ids),
  toPayload: incidentChangeToPayload, // the kind's domain payload (outcome triggers)
  triggers: [incidentCreatedTrigger, incidentResolvedTrigger],
});
```

`defineEntity` throws at registration when a trigger is defined for another entity kind.

> [!IMPORTANT]
> The qualified trigger id (`${pluginId}.${trigger.id}`) is what automations store in `trigger.event`, so it is persisted. Keep each trigger's local `id` unchanged when you move a trigger to `defineEntity`. The healthcheck triggers use underscore ids (`healthcheck.system_degraded`), the catalog ones `created` / `updated` / `deleted`. Several triggers may fire for one change; their ids are returned in declaration order.

### Trigger payload mappers

The generic entity-change shape (`{ kind, id, prev, next, delta, changedFields, ... }`) is engine-internal. Operators author filters and templates against the DOMAIN-named payload your trigger declares via `payloadSchema` - `trigger.payload.incidentId`, `trigger.payload.systemId`, `trigger.payload.previousStatus`. Each trigger's `toPayload` builds that payload, so the runtime `trigger.payload` matches the schema by construction.

A mapper is pure and synchronous and receives an `EntityChangeOf<State>`: the change with `prev` / `next` already parsed against the entity's state schema. The compiler checks that its return type fits the trigger's `payloadSchema`; when two triggers of one entity need different shapes (for example a `deleted` payload with fewer required fields), give each its own mapper instead of casting.

At runtime Stage 2 validates every built payload before it starts a run:

1. `prev` / `next` are parsed against the entity's state schema.
2. The trigger's `toPayload` maps the parsed change.
3. The result is parsed against the trigger's `payloadSchema`.

A change that fails any step is logged (`Skipping trigger <id> for <kind> <id>: <reason>`) and skipped; no run starts on an undeclared payload. The kind-level `toPayload` on `defineEntity` feeds outcome triggers the same way, after the state parse.

Fields a trigger's `payloadSchema` declares but that are NOT derivable from the reactive entity state (for example an incident's `title` / `createdAt`) should be marked OPTIONAL on the schema - the entity-driven payload cannot carry them.

## Test it

Check that your plugin declares the entity, and test your `read` accessor like any other query of your service:

```ts
import { expect, it } from "bun:test";
import { entityExtensionPoint } from "@checkstack/automation-backend-api";
import { createTestPlugin } from "@checkstack/test-utils-backend";
import plugin from "./index";

it("declares the incident entity", async () => {
  const app = createTestPlugin({ plugin });
  await app.boot();

  const [call] = app.contributionsTo(entityExtensionPoint);
  expect(call).toMatchObject({
    method: "defineEntity",
    args: [{ kind: "incident" }],
  });
});
```

## How automations consume entities

Two reactive consumers read entity state through each kind's `read` accessor, both kind-agnostically:

- **Scope projection.** Before a run starts (and on resume, and at the trigger gate), the engine resolves the referenced entity refs through each kind's `getMany` resolver (which routes to that kind's `read`) and folds them into scope under `state.<kind>.<id>.<field>`. Conditions and templates read it as plain data: `state.slo['payments-slo'].budgetRemainingPercent`, `state.incident['abc'].severity`. This minimal `state.<kind>` view is the small reactive subset each kind's `defineEntity` exposes. Health additionally has a SEPARATE, richer projection: `scope.health.*` is the full health condition snapshot (status, latency, success rate, in-maintenance, transitions-in-window, ...) resolved through the healthcheck RPC, because the health aggregate is computed on read rather than stored as a framework row. `state.health.*` is the minimal reactive entity view, `scope.health.*` is the rich snapshot the structured `state` / `numeric_state` evaluators read, owned solely by the RPC path.
- **Reactive `wait_until`.** A suspended `wait_until` never polls. At suspend time the engine statically extracts the `state.*` refs the condition reads and inserts wake-index rows keyed by `${kind}:${id}`. A relevant change wakes the wait, re-resolves scope, and re-evaluates the condition synchronously. When an id is dynamic the engine records a kind-level wildcard `${kind}:*` so the wait wakes on any change of that kind and re-evaluates - a few extra wakes, never a silent stall.

```yaml
# React to an SLO budget threshold.
triggers:
  - event: healthcheck.system_health_changed
conditions:
  - numeric_state:
      value: "state.slo['payments-slo'].budgetRemainingPercent"
      below: 20
actions:
  - id: notify
    action: notification.send
    config: { userId: "<user id>", title: "Payments error budget under 20%", body: "See the SLO" }
```

See [the sensing layer](/checkstack/developer-guide/backend/automations/sensing-layer/) for the condition grammar and the `state.<kind>` scope reference, and [the reactive dispatch pipeline](/checkstack/developer-guide/backend/automations/reactive-dispatch/) for how a change becomes a run.
