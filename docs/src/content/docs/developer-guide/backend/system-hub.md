---
title: "System hub"
description: "How catalog aggregates one system's situation and recent activity from domain contributors, and how a plugin contributes to it."
---

The system hub is the per-system page's backend: one read for "what is going on with this system right now" (`catalog.getSystemSituation`) and one for "what changed recently" (`catalog.getSystemActivity`). The catalog plugin owns both reads and the merge rules; each domain plugin that knows something about a system contributes a slice through `systemHubExtensionPoint`. Platform data (status pages, automation runs, GitOps syncs) is read by catalog itself through those platforms' contracts, with the caller's own permissions.

## The two reads

Both procedures take a `systemId`, require `catalog.system` read on that system (`instanceAccess.idParam`) and are exposed to the AI assistant.

```ts
// catalog.getSystemSituation
interface SituationInput { systemId: string; environmentId?: string | null }
interface SituationOutput {
  systemId: string;
  evaluatedAt: Date;
  status: StatusKind;            // up | degraded | down | maintenance | nodata | paused
  since: Date | null;
  sinceEnvironmentId: string | null;
  environments: Array<{ environmentId: string; name: string; status: StatusKind }>;
  failing: SystemFailingItem[];  // checks, SLOs, anomalies
  response: { incidents: SystemSituationIncident[]; maintenances: SystemSituationMaintenance[] };
  reach: {
    downstream: SystemDownstreamItem[];
    hiddenDownstreamCount: number;
    statusPageComponents: SystemStatusPageComponent[];
  };
  coverage: { checkedSources: string[]; inaccessibleSources: string[]; failedSources: string[] };
}

// catalog.getSystemActivity
interface ActivityInput { systemId: string; limit?: number /* 1..100, default 20 */; before?: Date }
interface ActivityOutput { items: SystemActivityItem[]; coverage: SystemHubCoverage }
```

The schemas live in `@checkstack/catalog-common` (`system-situation.ts`). Activity is paged with `before`: pass the `at` of the last item to get the next page.

`coverage` is what keeps the hub honest. A source the caller may not read is listed in `inaccessibleSources`, a source that threw or timed out (2 seconds per source) in `failedSources`. Neither is ever reported as "all clear".

## Merge rules

catalog merges contributor slices with pure, tested functions (`merge.logic.ts`):

- **status**: worst wins by the shared status rank (down > degraded > nodata > maintenance > paused > up). With no status slice at all the system is `nodata`.
- **since**: from the slice that set the worst status (the earliest among equally-worst slices).
- **failing**: worst first, then longest failing, then name.
- **incidents**: status-forcing incidents first, then most recently updated. **maintenances**: soonest first.
- **downstream**: deduplicated by system at the smallest depth; hidden counts add up. Each item's `status` is the one system status (see below), not just check health.
- **activity**: newest first, strictly older than `before`, deduplicated by id, capped at `limit`.

## Contributing a source

A domain backend imports `systemHubExtensionPoint` from the catalog's contract package, `@checkstack/catalog-backend-api` (never from `@checkstack/catalog-backend`: a domain backend does not depend on another domain backend), and contributes once in `init`:

```ts
import { systemHubExtensionPoint, defineSystemHubChangeHook } from "@checkstack/catalog-backend-api";

env.getExtensionPoint(systemHubExtensionPoint).register(
  {
    id: "incident",
    // { kind: "system", rule }: the caller needs system read AND `rule` globally
    // (or a team grant on the system), e.g. incidentAccess.incident.read.
    // { kind: "delegated" }: the contributor reads only data every system reader
    // may see (platform changes such as renames), so no feature rule applies.
    access: { kind: "system", rule: incidentAccess.incident.read },
    readSituation: async ({ systemId, environmentId, user, auth }) => ({
      accessible: true,
      value: { incidents: await openIncidentsFor(systemId) },
    }),
    readActivity: async ({ systemId, before, limit }) => ({
      accessible: true,
      value: await incidentActivityFor({ systemId, before, limit }),
    }),
    changeHooks: Object.values(incidentHooks).map((hook) =>
      defineSystemHubChangeHook({
        hook,
        systemIds: (payload) => payload.systemIds,
      }),
    ),
  },
);
```

Rules for a contributor:

- Read **shared, durable storage** with an indexed per-system query. Never fan out over a list, never read process-local state (see the state-and-scale rule).
- Pick `access` to mirror the domain's own per-system read endpoint, so the hub never shows more than that endpoint would. A `system` source without the feature's read rule (or a team grant on the system) lands in `inaccessibleSources`.
- A per-system read is keyed by a SYSTEM id, so there is no mode that checks that id against the feature's own type: no grant is ever keyed that way, so such a gate would 403 team members and skip the system's privacy.
- Drop team-private objects the caller cannot read (e.g. a private incident on a readable system) inside `readSituation` / `readActivity`, with `keepReadableObjects` / `filterReadableObjectIds` from `@checkstack/backend-api`. The system gate says nothing about a private child.
- The `id` must be your plugin id or start with `<pluginId>.`; the registry verifies this at registration, so a plugin cannot squat another's source.
- Beyond the fixed parts (`status`, `failing`, `incidents`, `maintenances`, `downstream`) a source can add OPEN `sections`: titled lists of generic rows the hub renders without any catalog change. Section ids are qualified with your plugin id by the hub.
- Activity item ids are `${id}:${nativeId}`; every item carries `kind`, `at`, a one-line `title` and an optional `href`, `actor` and `status`.
- Return `{ accessible: false }` when a finer check denies the caller; throwing lands the source in `failedSources`.

## Live updates

The frontend refetches the hub on the `catalog.system.situation_changed` signal (`SYSTEM_SITUATION_CHANGED`, payload `{ systemId, sourceId? }`). It is emitted in two ways:

- catalog subscribes to every contributor's `changeHooks` (work-queue delivery, so one pod broadcasts per event) and re-emits the signal for the systems each payload names;
- a source without a suitable hook broadcasts the signal itself: health checks next to `SYSTEM_STATUS_CHANGED` and whenever the per-check status vector changes, maintenance for every `maintenance.updated` broadcast.

Writers announce their changes so the hub and triage refresh without waiting for the next fetch:

- SLO and anomaly relay their existing domain signals through `withSystemSituationRelay` (`defineSituationRelay` names the source id), so every SLO or anomaly change also emits the situation signal.
- Platform sources define a hook and know nothing about systems: `statusPageHooks.systemReferencesChanged` (`statuspage.system-references.announced`; a status page's system references changed, with the before and after sets), `automationHooks.runChanged` (a run started, finished or changed status) and `gitopsHooks.syncEventRecorded` (a sync event was written). catalog adapts them in `createPlatformChangeContributors()` and maps each payload to the systems it names, then emits the signal.
- Automation actions that write maintenance through the entity handle call `MaintenanceActionDeps.onChanged`, which invalidates the cache and broadcasts `MAINTENANCE_UPDATED` like the UI path does.

```ts
// A platform plugin announces; the domain plugin (catalog) subscribes.
await emitHook({
  hook: automationHooks.runChanged,
  payload: { runId, automationId, contextKey, status },
});
```

## Contributors in the tree

| Source | Access | Situation | Activity |
| --- | --- | --- | --- |
| `healthcheck` | system | status, since, environments, failing checks (locations, newest failing result) | status transitions, configuration change log |
| `incident` | system | open incidents (`INC-<n>`), status forced by a health override | opened, status changes |
| `maintenance` | system | scheduled and running windows, `maintenance` status while running | scheduled, started, completed |
| `dependency` | `dependency.dependency.read` | downstream reach (3 hops), unreadable systems counted as hidden | - |
| `slo` | system | breaching (down) and at-risk (degraded) objectives | - |
| `anomaly` | `anomaly.anomaly_feed.read` | confirmed, unsuppressed anomalies | - |
| `status-page`, `automation`, `gitops` | caller's own rights (platform reads) | status page components | automation runs, GitOps syncs of the System entity |

## The health-check change log

Every configuration and assignment write appends a row to `health_check_config_changes` (created, updated, deleted, paused, resumed, assigned, unassigned), from the API (actor = the user or application) and from GitOps (actor `GitOps`, logged only when a sync really changed something). Updates store a field-level diff built from the **redacted** configurations, and any secret-looking key is masked as a second line of defence, so no secret value enters the log. Rows outlive a deleted configuration and are pruned after 90 days by the health-check retention job.

A change that only touches a secret reference still appears in the log: `buildSecretChanges` (`config-secret-diff.ts`) compares the secret names a configuration references before and after and adds entries such as `secrets.API_TOKEN` (added, removed) or `[secret updated]` for a rotated inline value. Entries carry secret NAMES only, never values.

## Frontend slot contract

`@checkstack/catalog-common` (`system-tabs.ts`) defines the slots the system page renders, so plugins can add to the hub without catalog knowing them: `SystemTabsSlot` (tabs, owned or container), `SystemTabSectionsSlot`, `SystemOverviewCardsSlot`, `SystemActionsSlot`, `SystemSettingsSectionsSlot` and `SystemRailSectionsSlot`, with `orderSystemTabs` and `isSystemTabVisible` helpers. Tab ids match `/^[a-z][a-z0-9-]{1,31}$/`.

## Environment words agree with the system status

Only health checks know environments, so the per-environment statuses come from the health check slice. An incident that forces the status, a breaching SLO, a maintenance window or a triage group describe the WHOLE system. `mergeSituation` therefore calls `foldSystemWideStatus`: when the rolled-up `status` is `down`, `degraded` or `maintenance` and worse than every environment (no environment explains it), each environment lower than it is raised to it. A cause an environment already explains ("production down, staging up") is left untouched. The header badge and the "production down, staging up" meta line then never contradict each other.

## The banner status comes from triage

The `triage` platform plugin owns the per-system issue state, so `catalog.getSystemSituation` takes its status from the system's triage group (`triage.getIssues` with `systemId`), read through a client bound to the caller. catalog-backend is the more specific package, so it imports `@checkstack/triage-common` (platform) and triage never imports catalog: no cycle. The seam is `createSystemHubService({ statusSource })` with the `SituationStatusSource` interface; `index.ts` wires `createTriageStatusSource()`.

The merge rule (`applyStatusSource`, pure and tested):

- A triage group with a status wins: the contributors' status slices are dropped, but their per-environment statuses are kept (triage does not carry them) and `since` falls back to the earliest contributor slice with the same status.
- No group, a group whose issues are all neutral, a denied read (the caller holds neither `triage.issues` nor a team grant on a system), a failed read or a timeout leave the contributors in charge. The `triage` source is then NOT listed in `coverage`, because it is an optional enhancer: a system with no data must not turn "up" just because triage lists no issue for it.

```ts
export interface SituationStatusSource {
  sourceId: string;
  read(context: {
    systemId: string;
    environmentId: string | null;
    user: CatalogAccessCaller;
    clients: SystemHubPlatformClients; // bound to the caller
  }): Promise<SystemHubResult<SystemHubStatusPart | null>>; // null = no opinion
  // The issue verdict of other systems (the downstream ones), read as the caller.
  readVerdicts?(context: {
    systemIds: readonly string[];
    environmentId: string | null;
    user: CatalogAccessCaller;
    clients: SystemHubPlatformClients;
  }): Promise<ReadonlyMap<string, StatusKind | null>>;
}
```

### Downstream carries the one system status

The contributors report a downstream system's measured check health (the `dependency` contributor's `resolveStatuses` is a trusted lookup of health only, and stays that way: dependency-backend never reads triage for it). After merging, `readSituation` asks the status source for the verdicts of the downstream systems (`readVerdicts`: one batched `triage.getIssues` with `systemIds`, as the caller, in chunks of 500) and overlays them with `overlayStatusVerdicts`. `reach.downstream[].status` is therefore the same resolved status the Systems list shows, for the UI and for AI and MCP consumers of `catalog.getSystemSituation` alike: an open major incident with healthy checks reads `down`, a minor incident alone reads `up`. A denied, failed or slow verdict read keeps the health-only status. Both halves follow the situation's `environmentId`: the verdict overlay, and the check health itself (`resolveStatuses({ systemIds, environmentId })` reads the environment slice through `getBulkSystemHealthStatus({ environmentId })`, or the rollup when none is selected), so an environment-scoped view never mixes slices.

## Automation runs for one system

`automation.listAutomations` takes an optional `systemId`: it returns the automations that have a run whose context is that system (a `selectDistinct` over `context_key`, then an `id IN (...)` filter in the store). The Automations list reads it from `?system=<id>` (alias `?systemId=`) and shows a removable "Automations that ran for <system>" chip; the system page's **View in Automations** link points there.

`automation.listRunsForSystem` returns the runs whose context is the system (`context_key`, served by the `automation_runs_context_started_idx` index), newest first and grouped by automation. It is `instanceAccess: { by: "listFilter" }`: the caller's read scope over automations is part of the SQL query, so a team-scoped reader sees only runs of automations they can read and `limit` only ever counts readable runs. The hub's activity feed and the **Automations** tab of the system page both read it.

## Open sections

Return `sections` from `readSituation` to show a part of the system the catalog does not know about (a cost source, a service catalog):

```ts
readSituation: async ({ systemId }) => ({
  accessible: true,
  value: {
    sections: [
      {
        id: "spend", // becomes "cost.spend"
        title: "Monthly spend",
        items: [{ id: "compute", label: "Compute", detail: "$120", href: "/cost/compute" }],
        hiddenCount: 0,
      },
    ],
  },
}),
```
