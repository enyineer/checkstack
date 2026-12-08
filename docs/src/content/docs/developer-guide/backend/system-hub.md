---
title: "System hub"
description: "How catalog aggregates one system's situation and recent activity from domain contributors, and how a plugin contributes to it."
---

The system hub is the per-system page's backend: one read for "what is going on with this system right now" (`catalog.getSystemSituation`) and one for "what changed recently" (`catalog.getSystemActivity`). The catalog plugin owns both reads and the merge rules; each domain plugin that knows something about a system contributes a slice through `systemHubExtensionPoint`. Platform data (status pages, automation runs, GitOps syncs) is read by catalog itself through those platforms' contracts, with the caller's own permissions.

## The two reads

Both procedures take a `systemId`, require `catalog.system` read on that system (`instanceAccess.idParam`) and are exposed to the AI assistant.

```ts
// catalog.getSystemSituation
input:  { systemId: string; environmentId?: string | null }
output: {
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
input:  { systemId: string; limit?: number /* 1..100, default 20 */; before?: Date }
output: { items: SystemActivityItem[]; coverage: SystemHubCoverage }
```

The schemas live in `@checkstack/catalog-common` (`system-situation.ts`). Activity is paged with `before`: pass the `at` of the last item to get the next page.

`coverage` is what keeps the hub honest. A source the caller may not read is listed in `inaccessibleSources`, a source that threw or timed out (2 seconds per source) in `failedSources`. Neither is ever reported as "all clear".

## Merge rules

catalog merges contributor slices with pure, tested functions (`merge.logic.ts`):

- **status**: worst wins by the shared status rank (down > degraded > nodata > maintenance > paused > up). With no status slice at all the system is `nodata`.
- **since**: from the slice that set the worst status (the earliest among equally-worst slices).
- **failing**: worst first, then longest failing, then name.
- **incidents**: status-forcing incidents first, then most recently updated. **maintenances**: soonest first.
- **downstream**: deduplicated by system at the smallest depth; hidden counts add up.
- **activity**: newest first, strictly older than `before`, deduplicated by id, capped at `limit`.

## Contributing a source

A domain backend imports `systemHubExtensionPoint` from `@checkstack/catalog-backend` and contributes once in `init`:

```ts
import { systemHubExtensionPoint, systemHubChangeHook } from "@checkstack/catalog-backend";

env.getExtensionPoint(systemHubExtensionPoint).contribute(
  {
    sourceId: "incident",
    // "system": follows the system's readability (parentScope semantics).
    // { kind: "rule", rule }: the caller needs `rule` for this system
    // (idParam: systemId semantics), e.g. dependency.read.
    access: { kind: "system" },
    readSituation: async ({ systemId, environmentId, user, auth }) => ({
      accessible: true,
      value: { incidents: await openIncidentsFor(systemId) },
    }),
    readActivity: async ({ systemId, before, limit }) => ({
      accessible: true,
      value: await incidentActivityFor({ systemId, before, limit }),
    }),
    changeHooks: [
      systemHubChangeHook({
        hook: incidentHooks.lifecycleChanged,
        systemIds: (payload) => payload.systemIds,
      }),
    ],
  },
  pluginMetadata,
);
```

Rules for a contributor:

- Read **shared, durable storage** with an indexed per-system query. Never fan out over a list, never read process-local state (see the state-and-scale rule).
- Pick `access` to mirror the domain's own per-system read endpoint, so the hub never shows more than that endpoint would.
- Activity item ids are `${sourceId}:${nativeId}`; every item carries `kind`, `at`, a one-line `title` and an optional `href`, `actor` and `status`.
- Return `{ accessible: false }` when a finer check denies the caller; throwing lands the source in `failedSources`.

## Live updates

The frontend refetches the hub on the `catalog.system.situation_changed` signal (`SYSTEM_SITUATION_CHANGED`, payload `{ systemId, sourceId? }`). It is emitted in two ways:

- catalog subscribes to every contributor's `changeHooks` (work-queue delivery, so one pod broadcasts per event) and re-emits the signal for the systems each payload names;
- a source without a suitable hook broadcasts the signal itself: health checks next to `SYSTEM_STATUS_CHANGED` and whenever the per-check status vector changes, maintenance for every `maintenance.updated` broadcast.

## Contributors in the tree

| Source | Access | Situation | Activity |
| --- | --- | --- | --- |
| `healthcheck` | system | status, since, environments, failing checks (locations, newest failing result) | status transitions, configuration change log |
| `incident` | system | open incidents (`INC-<n>`), status forced by a health override | opened, status changes |
| `maintenance` | system | scheduled and running windows, `maintenance` status while running | scheduled, started, completed |
| `dependency` | `dependency.read` | downstream reach (3 hops), unreadable systems counted as hidden | - |
| `slo` | system | breaching (down) and at-risk (degraded) objectives | - |
| `anomaly` | `anomaly.feed.read` | confirmed, unsuppressed anomalies | - |
| `status-page`, `automation`, `gitops` | caller's own rights (platform reads) | status page components | automation runs, GitOps syncs of the System entity |

## The health-check change log

Every configuration and assignment write appends a row to `health_check_config_changes` (created, updated, deleted, paused, resumed, assigned, unassigned), from the API (actor = the user or application) and from GitOps (actor `GitOps`, logged only when a sync really changed something). Updates store a field-level diff built from the **redacted** configurations, and any secret-looking key is masked as a second line of defence, so no secret value enters the log. Rows outlive a deleted configuration and are pruned after 90 days by the health-check retention job.

## Frontend slot contract

`@checkstack/catalog-common` (`system-tabs.ts`) defines the slots the system page renders, so plugins can add to the hub without catalog knowing them: `SystemTabsSlot` (tabs, owned or container), `SystemTabSectionsSlot`, `SystemOverviewCardsSlot`, `SystemActionsSlot`, `SystemSettingsSectionsSlot` and `SystemRailSectionsSlot`, with `orderSystemTabs` and `isSystemTabVisible` helpers. Tab ids match `/^[a-z][a-z0-9-]{1,31}$/`. The older `SystemDetailsTopSlot`, `SystemDetailsSlot`, `SystemMetaSlot` and `SystemEditorSlot` are deprecated and still rendered for one release.

> [!NOTE]
> The hub's banner status is designed to come from the triage platform later: `createSystemHubService` accepts a `statusSource` that replaces the contributors' status slices without changing the contract.
