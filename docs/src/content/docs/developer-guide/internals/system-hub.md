---
title: "System hub internals"
description: "How the catalog builds the system page: the contributors in the tree, the triage status, downstream systems and the change log."
---

This page is for people who change the system page. To add something to it from a plugin, read [System hub](/checkstack/developer-guide/backend/system-hub/).

## Contributors in the tree

| Source | Access | Situation | Activity |
| --- | --- | --- | --- |
| `healthcheck` | system | status, since, environments, failing checks (locations, newest failing result) | status transitions, configuration change log |
| `incident` | system | open incidents (`INC-<n>`), status forced by a health override | opened, status changes |
| `maintenance` | system | scheduled and running windows, `maintenance` status while running | scheduled, started, completed |
| `dependency` | `dependency.dependency.read` | downstream reach (3 hops), unreadable systems counted as hidden | - |
| `slo` | system | missed, at-risk and currently losing objectives, all `degraded`: an SLO looks back, so it never makes a system `down` | - |
| `anomaly` | `anomaly.anomaly_feed.read` | confirmed anomalies that nobody ignores | - |
| `status-page`, `automation`, `gitops` | caller's own rights (platform reads) | status page components | automation runs, GitOps syncs of the System entity |

## The health-check change log

Every configuration and assignment write appends a row to `health_check_config_changes` (created, updated, deleted, paused, resumed, assigned, unassigned), from the API (actor = the user or application) and from GitOps (actor `GitOps`, logged only when a sync really changed something). Updates store a field-level diff built from the **redacted** configurations, and any secret-looking key is masked as a second line of defense, so no secret value enters the log. Rows outlive a deleted configuration and are pruned after 90 days by the health-check retention job.

A change that only touches a secret reference still appears in the log: `buildSecretChanges` (`config-secret-diff.ts`) compares the secret names a configuration references before and after and adds entries such as `secrets.API_TOKEN` (added, removed) or `[secret updated]` for a rotated inline value. Entries carry secret NAMES only, never values.

## Environment words agree with the system status

Only health checks know environments, so the per-environment statuses come from the health check slice. An incident that forces the status, a missed SLO, a maintenance window or a triage group describe the WHOLE system. `mergeSituation` therefore calls `foldSystemWideStatus`: when the rolled-up `status` is `down`, `degraded` or `maintenance` and worse than every environment (no environment explains it), each environment lower than it is raised to it. A cause an environment already explains ("production down, staging up") is left untouched. The header badge and the "production down, staging up" meta line then never contradict each other.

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
