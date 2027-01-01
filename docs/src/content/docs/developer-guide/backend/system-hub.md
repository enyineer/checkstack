---
title: "System hub"
description: "How catalog aggregates one system's situation and recent activity from domain contributors, and how a plugin contributes to it."
---

The system hub is the per-system page's backend: one read for "what is going on with this system right now" (`catalog.getSystemSituation`) and one for "what changed recently" (`catalog.getSystemActivity`). The catalog plugin owns both reads and the merge rules; each domain plugin that knows something about a system contributes a slice through `systemHubExtensionPoint`. Platform data (status pages, automation runs, GitOps syncs) is read by catalog itself through those platforms' contracts, with the caller's own permissions.

## The two reads

Both procedures take a `systemId`, require `catalog.system` read on that system (`instanceAccess: { by: "id" }`) and are exposed to the AI assistant.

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
    failedSources: string[];     // failed sources that feed this part
  };
  coverage: {
    checkedSources: string[];
    inaccessibleSources: string[];
    failedSources: string[];
    sourceLabels: Record<string, string>; // every id above, in plain words
  };
}

// catalog.getSystemActivity
interface ActivityInput { systemId: string; limit?: number /* 1..100, default 20 */; before?: Date }
interface ActivityOutput { items: SystemActivityItem[]; coverage: SystemHubCoverage }
```

The schemas live in `@checkstack/catalog-common` (`system-situation.ts`). Activity is paged with `before`: pass the `at` of the last item to get the next page.

`coverage` is what keeps the hub honest. A source the caller may not read is listed in `inaccessibleSources`, a source that threw or timed out (2 seconds per source) in `failedSources`. Neither is ever reported as "all clear". The system page and the preview drawer warn that problems may be missing while a source is in `failedSources`, including a failed source of the open issues, and the "Used by" list does not claim that nothing depends on the system.

## Merge rules

catalog merges contributor slices with pure, tested functions (`merge.logic.ts`):

- **status**: worst wins by the shared status rank (down > degraded > nodata > maintenance > paused > up). With no status slice at all the system is `nodata`.
- **since**: from the slice that set the worst status (the earliest among equally-worst slices).
- **failing**: worst first, then longest failing, then name.
- **incidents**: status-forcing incidents first, then most recently updated. **maintenances**: soonest first.
- **downstream**: deduplicated by system at the smallest depth; hidden counts add up. Each item's `status` is the one system status (see [System hub internals](/checkstack/developer-guide/internals/system-hub/)), not just check health.
- **activity**: newest first, strictly older than `before`, deduplicated by id, capped at `limit`.

## Contributing a source

A domain backend imports `systemHubExtensionPoint` from the catalog's contract package, `@checkstack/catalog-backend-api` (never from `@checkstack/catalog-backend`: a domain backend does not depend on another domain backend), and contributes once in `init`:

```ts
import { systemHubExtensionPoint, defineSystemHubChangeHook } from "@checkstack/catalog-backend-api";

env.getExtensionPoint(systemHubExtensionPoint).register(
  {
    id: "incident",
    label: "incidents",   // plain words, used inside a sentence
    feedsReach: false,    // true when you return `downstream` entries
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
- `label` is required. Write it the way it reads inside "Could not read ... ." ("health checks", "SLOs"). The hub puts it in `coverage.sourceLabels`, and every client names your source with it.
- `feedsReach` is required. Set it to `true` when your source returns `downstream` entries: if the source then fails, the hub lists it in `reach.failedSources`, and the "Used by" list is not read as complete.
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
- Platform sources define a hook and know nothing about systems: `statusPageHooks.systemReferencesChanged` (`statuspage.system-references.announced`; a status page's system references changed; the payload is `{ pageId, systemIds }` with every system it showed before or shows now), `automationHooks.runChanged` (a run with a context key was created or changed status) and `gitopsHooks.syncEventRecorded` (a sync event was written). catalog adapts them in `createPlatformChangeContributors()` and maps each payload to the systems it names, then emits the signal.
- Automation actions that write maintenance through the entity handle call `MaintenanceActionDeps.onChanged`, which invalidates the cache and broadcasts `MAINTENANCE_UPDATED` like the UI path does.

```ts
// A platform plugin announces; the domain plugin (catalog) subscribes.
await emitHook({
  hook: automationHooks.runChanged,
  payload: { runId, contextKey },
});
```

## Frontend slot contract

`@checkstack/catalog-common` (`system-tabs.ts`) defines the slots the system page renders, so plugins can add to the hub without catalog knowing them: `SystemTabsSlot` (tabs, owned or container), `SystemTabSectionsSlot`, `SystemOverviewCardsSlot`, `SystemActionsSlot`, `SystemSettingsSectionsSlot` and `SystemRailSectionsSlot`, with `orderSystemTabs` and `isSystemTabVisible` helpers. Tab ids match `/^[a-z][a-z0-9-]{1,31}$/`.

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

## Inside the platform

To change the platform itself, read [System hub internals](/checkstack/developer-guide/internals/system-hub/).
