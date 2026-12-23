---
title: Triage (issues, Home scopes and My tasks)
description: The triage platform contract - how plugins contribute issues, Home scopes, a system directory and My tasks, and how triage aggregates, gates and caches them.
---

Triage is the platform plugin that answers "what needs attention right now" across every system. It owns the `triage.getIssues` contract behind Home, the system-page banner, navigation badges, the favicon and the `system.issues` AI tool. Triage imports no domain plugin: health checks, SLOs, incidents, maintenances, anomalies, dependencies, log/metric/trace streams and automations each contribute their own issues through the extension points on this page.

## Packages

| Package | Contents |
| --- | --- |
| `@checkstack/triage-common` | The RPC contract (`triageContract`, `TriageApi`), zod schemas, severity helpers, access rules, the `TRIAGE_ISSUES_CHANGED` signal and the AI result projection. |
| `@checkstack/triage-backend-api` | The contract a contributing plugin imports: every extension point (issues, scopes, system directory, responders, tasks, timelines, wall views, coverage gaps, acknowledge), their definition types and the helpers for contributors (`withTriageNotify`, `filterAccessibleIds`, `createLinkedStreamTriageSource`, `signalToDraft`, `createTriageChangeNotifier`). |
| `@checkstack/triage-backend` | The plugin only: the aggregation rules, the per-source gate wiring, acknowledgement/snooze storage and the registries behind the extension points. It exports nothing to import; contribute through `triage-backend-api`. |
| `@checkstack/triage-frontend` | Home's first section ("Needs attention", a `HomeSectionSlot` filler at order 0, and the wall screen in kiosk mode), the Home sidebar badge (`IaBadgeSlot`), the live favicon source (`AppStatusSlot`), Settings > Organization > Wall links and the anonymous wall page (`/triage/wall`). |

## Contribute an issue source

A source returns issue drafts for ALL systems from shared, durable storage. Triage caches that global result per source on the shared platform cache, applies the per-principal gate centrally, and merges every source into per-system groups.

```ts
import type { AccessRule } from "@checkstack/common";
import type { TriageIssueDraft, TriageIssueKind } from "@checkstack/triage-common";

interface TriageIssueSource {
  /**
   * Your local id (`issues`); triage sees `slo.issues`. Part of every issue id
   * (`${id}:${systemId}:${dedupeKey}`) and of the stored acknowledgement
   * fingerprints, so never rename it.
   */
  id: string;
  /** Human title shown to a caller who cannot read the source (`sourceLabels`). A `Text`. */
  label: Text;
  /**
   * The kinds this source reports, from defineTriageIssueKind. A draft without
   * its own `kind` gets the first; a source with several sets `kind` on the rest.
   */
  kinds: readonly [TriageIssueKindDefinition, ...TriageIssueKindDefinition[]];
  /** Global read rule. Holders (and services) see everything the source reports. */
  accessRule: AccessRule;
  /** Team-grant type the gate checks. Defaults to the type derived from `accessRule`. */
  resourceType?: string;
  /** Read the current issues for ALL systems. */
  readAll(): Promise<TriageIssueDraft[]>;
  /**
   * Optional narrow read: the issues of ONLY these systems (must equal `readAll()`
   * filtered). Triage uses it where it needs a few systems' own issues (the
   * descriptor stored with an acknowledgement or snooze) instead of the global read.
   */
  readForSystems?(args: { systemIds: readonly string[] }): Promise<TriageIssueDraft[]>;
  /**
   * Register triage's change listener (use `createTriageChangeNotifier`).
   * Returns the UNSUBSCRIBE; triage calls it when your plugin is uninstalled.
   */
  subscribe?(listener: (args: { systemIds?: string[] }) => void): () => void;
  /** Override the 15 s cache TTL. */
  cacheTtlMs?: number;
}
```

### Issue kinds

Triage names no domain kind. Each source declares its kinds with `defineTriageIssueKind` from `@checkstack/triage-common`: the words Home and the verdict use (`label`, `reason` and `primaryActionLabel` are `Text`), and how they relate to other kinds on the same system. Kind ids are qualified by the declaring plugin (`<pluginId>.<kind>`), including the ids in `demotes` and `absorbs`, which name other plugins' kinds. A reference to a kind no installed source declares simply never matches (triage logs it once at boot). Triage applies the relations generically.

```ts
import { defineTriageIssueKind } from "@checkstack/triage-common";

export const INCIDENT_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "incident",
  label: "Incident", // row label on Home
  reason: "Open incident", // the verdict reason when it drives a status
  primaryActionLabel: "Open incident", // the group's primary action links here
  absorbs: ["healthcheck.check"], // check issues fold into the worst incident
});

export const MAINTENANCE_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "maintenance",
  label: "Maintenance",
  reason: "Maintenance",
  demotes: ["healthcheck.check"], // check issues are expected during a maintenance
  demotedStatus: "maintenance", // the status demoted issues stand for (omit for a neutral demotion)
});
```

Every served issue carries `kindLabel`, `kindReason` and, when its kind declares one, `primaryActionLabel`, so the frontend keeps no per-kind table. A draft may set another declared kind id; an undeclared id gets the plain `Other` / `Issue` words. `scripts/triage-kinds-contributed.test.ts` fails when triage source compares an issue kind to a contributed id or keys a map by kind.

A draft carries the system, a stable `dedupeKey` (an incident id, a check `configurationId:environmentId`, an objective id), a `severity` (`critical` | `error` | `warn` | `info`, where `info` is what every screen calls "Watch"), a `title`, and optionally `kind`, `status` (a Porcelain `StatusKind`), `detail`, `since`, `environmentId`, `foldedCount` / `foldedUnit`, `href` and `problemHref` with the qualified `accessRule` their target needs, `relatedIncidentId`, `causedBySystemId` and `gateResourceId`.

Give an issue ONE row per underlying condition and a title a person can read, never a raw field path. The anomaly source folds every anomalous metric of one check and environment into one issue ("Response time above normal", or "3 metrics unusual") with the detail "observed 412 ms vs normal 300 ms". Fill `since` from durable data (a check's failing streak, an anomaly's start) so it stays stable across polls; an issue without it reads "since now" on every read.

`problemHref` is the page of the OPEN problem behind the issue (the problems platform opens one for a confirmed anomaly and a failing check). Resolve it with `findActiveMany` on your problem handle, one batched call per read, never one lookup per issue; it returns a `Map` keyed by the dedupe key, so look each draft up with the handle's `dedupeKeyOf({ key })`. Home's primary click target is `problemHref`, then the incident, then the system. There is no global "read problems" rule: a problem is readable per kind, so set `accessRule` to the rule the kind's gate names (the anomaly feed rule, the health status rule).

### Early signals

A condition that is not an issue yet (an unconfirmed anomaly, which never notifies) is contributed as an early signal instead, so it never reads as a problem:

```ts
interface TriageEarlySignals {
  /** Every current early signal for ALL systems (only `systemId` and `environmentId` are read). */
  readAll(): Promise<TriageIssueDraft[]>;
  /** Where "Review" goes for the counted systems, or null. */
  href(args: { systemIds: readonly string[] }): string | null;
}
// on the source: earlySignals?: TriageEarlySignals
```

`getIssues` counts the systems with a signal under the source's own gate, in the caller's scope, readable systems and environment, and returns `earlySignals: { systemCount, href } | null`. Signals are cached next to the source's issues (`<source id>#early`) and evicted with them.

Set `gateResourceId` when your team grants are keyed on something other than the system: SLOs gate on the objective id, incidents on the incident id, maintenances on the window id, streams on the stream id and automations on the automation id.

Register the source from your plugin's `init` and wire its change notifications through your existing broadcast signals:

```ts
import {
  createTriageChangeNotifier,
  triageIssueSourceExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";

// in registerInit({ init: async ({ signalService: raw, ... }) => { ... } })
const triageNotifier = createTriageChangeNotifier();
const signalService = withTriageNotify({
  signalService: raw,
  signals: [INCIDENT_UPDATED],
  notifier: triageNotifier,
});

env.getExtensionPoint(triageIssueSourceExtensionPoint).register(
  createIncidentTriageSource({ service, notifier: triageNotifier }),
);
```

`withTriageNotify` wraps the plugin's `SignalService`: every `broadcast` of a watched signal also evicts the source's cache entry and (debounced to once per second per pod) broadcasts `TRIAGE_ISSUES_CHANGED`. Watch status transitions, not per-run signals; the 15 s TTL bounds staleness of anything you do not watch.

Telemetry stream plugins build their source with `createLinkedStreamTriageSource`, which turns the existing `listLinkedStreamStatuses` result into one issue per linked system, keyed and gated per stream.

## System status

A group's status is the issue verdict of its system. `resolveSystemStatus` (`@checkstack/triage-common`) combines that verdict with the system's measured health into the ONE status every surface shows; see [Status model and glyphs](/checkstack/developer-guide/frontend/status-model/#one-status-per-system). A minor incident is neutral (no status), so it never changes a system's status.

## Aggregation rules

`computeSystemIssues` (pure, in `aggregate.ts`) turns the gated drafts into per-system issue lists:

1. **Merge**: drafts with the same issue id collapse into one (worst severity, summed `foldedCount`).
2. **Folding**: for each kind that `absorbs` others (an open incident absorbs check issues), issues of the absorbed kinds fold into the worst issue of the absorbing kind (`foldedIssueIds`, `foldedCount` adds up, unit `alerts`). An issue worse than the target is not folded, so a minor incident never hides a down check. Kinds nobody absorbs (SLO, anomaly, streams) stay separate rows.
3. **Downstream folding**: a system whose only issues name an upstream cause (`causedBySystemId`, set by the dependency source) caused by upstream systems that are in the list with a problem of their own is listed under the first such upstream's `downstreamSystemIds` instead of as its own group. In a cycle where both sides only have dependency issues, neither is a root, so nothing is hidden.
4. **Expected issues**: while an issue of a kind that `demotes` others is on the system (an in-progress maintenance demotes check issues), the demoted issues become `info` with status `maintenance` and `expectedDuringMaintenance: true`. They are still shown, never hidden.

Groups sort unacknowledged first, then by worst severity, issue count, oldest `since` and name.

## Scopes and the system directory

Home offers the scopes plugins contribute, plus the built-in `all`. A scope id is qualified by its plugin (`navigation.starred`, `catalog.teams`) and is what a user's saved Home preference stores; `getIssues` returns `availableScopes` (`{ id, label, order }`) and `scopeInfo` (`{ id, label, summary, emptyText? }`), so the frontend names no scope.

```ts
interface TriageScopeProvider {
  id: string;               // qualified (`<pluginId>.<scope>`), verified against your plugin
  label: Text;              // the switch label
  summary: Text;            // "Showing systems owned by your teams"
  emptyText?: Text;         // why it can be empty
  order?: number;           // lower first (default 100); `all` is last
  defaultCandidate?: boolean; // first candidate that resolves to a system is the default
  aliases?: readonly string[]; // retired ids (a bookmarked ?scope=teams still works)
  describe?(args: { principal: AuthUser }): Promise<{ summary: string }>;
  resolveSystemIds(args: { principal: AuthUser }): Promise<TriageScopeResolution>;
}
// { kind: "systems", systemIds } | { kind: "all" } | { kind: "unavailable" }

env.getExtensionPoint(triageScopeExtensionPoint).register(provider);
```

The system directory has its own SINGLE-OWNER extension point, `triageSystemDirectoryExtensionPoint`: a second contributing plugin fails its boot, naming both. A deleted system is announced by the generic `coreHooks.resourceDeleted` hook, not by the directory.

```ts
interface TriageSystemDirectory {
  describeSystems(args: { systemIds: string[] }): Promise<
    Array<{ id: string; name: string; href: string | null; ownerTeam: { id: string; name: string } | null }>
  >;
  countReadableSystems?(args: { principal: AuthUser }): Promise<number | null>;
  /** Every system id the principal can read (all for a service; null = unknown). */
  listReadableSystemIds?(args: { principal: AuthUser }): Promise<string[] | null>;
  /** Systems the given teams own or edit (resolves a wall link's teams scope). */
  listSystemIdsForTeams?(args: { teamIds: string[] }): Promise<string[]>;
}

env.getExtensionPoint(triageSystemDirectoryExtensionPoint).register(directory);
```

The catalog contributes the `catalog.teams` scope (systems the principal's teams own or edit, through auth's S2S `listObjectsForTeams`; `unavailable` for a principal with no teams) and the directory (names, the system route, the owning team through `getObjectOwners`, and the readable-system count). The navigation plugin contributes `navigation.starred`: the systems the user starred in the sidebar (`catalog.system` resource targets of their `star` items, in star order). It is `unavailable` for non-user principals and an empty `systems` list for a user with no stars, so an empty Starred scope stays Starred instead of falling back to All. When no scope is requested, Home uses the first default candidate (the catalog's teams scope) that resolves to at least one system, otherwise `all`. Passing `systemId` or `systemIds` ignores the scope.

`getIssues` also tells Home about the systems it does not list. `outsideScope: { down, degraded }` counts the systems that are Down or Degraded OUTSIDE the requested scope that the caller can read. It runs the same gated issues, readable-system filter, environment filter and group rules as the listed groups, so an unreadable system is never counted (`countOutsideScope`, pinned by `home-counts.test.ts` for a global-rule holder, a team-grant holder and a caller with neither). It is `null` for the `all` scope, for a system filter and for guests. Each group carries `ownerTeam` and `ownerSource` (`owner` for the owning team, `editor` when no team owns the system and an editor team stands in, `null` for no team); the catalog reads both in one batched `getObjectOwners({ fallbackToEditors: true })` call.

## Home scope reads and coverage gaps

Other Home sections (reliability, recurring problems, coverage) need the same systems the triage queue reads. Three procedures expose them, all handler-enforced with no instance-access mode (the contract carries an `accessNote`):

- `getScopeSystemIds({ scope, environmentId })` returns `{ systemIds }`: the Home scope resolved like `getIssues` (`scope` omitted means My teams when the caller has a team with systems, else All), narrowed to the top-bar environment, to the systems the caller may read and, without the global issues rule, to those a team grant covers (`issueScopeSystemIds`). A scope that does not apply to the caller (My teams without a team) is empty, never All. A guest gets nothing, and so does a caller with neither the rule nor a grant. `home-scope.test.ts` pins every principal kind.
- `getCoverageGaps({ scope, environmentId })` returns `{ items: Array<{ id, label, count, href }>, partial }`: how many systems of that scope lack something a system should have. A count of zero is omitted. Each contributor is called once with exactly the systems the caller may see, so a contributor never counts a system the caller cannot read. Each item's `href` is built by triage as `<systemsListHref>?coverage=<id>&scope=<effective scope>[&environment=<id>]`.
- `getCoverageGapSystems({ gapId, scope, environmentId })` returns `{ systemIds }`: the systems of that scope that have ONE gap. It runs the same contributor `describe` over the same narrowed system set as the count, so the list the Systems page filters by and the count Home shows are the same set. An unknown `gapId` is `NOT_FOUND`; a contributor that fails or times out is an error, never an empty list. `home-scope.test.ts` pins a global-rule holder, a team-grant holder, neither, a guest and a service caller, and that the list length equals the count.

The catalog sets `systemsListHref` on its system directory (the Systems list path); the Systems page reads the link back with `parseCoverageGapParams` and `buildCoverageGapHref` from `@checkstack/triage-common`, so the format has one definition.

Plugins contribute a gap through `triageCoverageGapExtensionPoint` (`register`). Registration is buffered by the platform, so load order does not matter; items are listed by `order` (default 100), then by `id`, and a duplicate `id` fails the contributing plugin's boot.

```ts
import { triageCoverageGapExtensionPoint } from "@checkstack/triage-backend-api";

env.getExtensionPoint(triageCoverageGapExtensionPoint).register({
  id: "catalog.no-owner", // qualified by your plugin
  label: "without owner", // a Text; follows the count: "2 without owner"
  order: 10, // relative position: lower first, default 100, ties by id
  describe: async ({ systemIds }) => ({
    // systemIds is already the caller's scope, narrowed to what they may see.
    // Return the AFFECTED ids: Home counts them, the Systems list filters by them.
    systemIds: await listSystemIdsWithoutOwner({ systemIds }),
  }),
});
```

Keep `describe` to one set-based read per batch of ids, never one query per system. A contributor that throws, or does not answer within 5 seconds, is logged and left out; the others are still returned and `partial` is `true`, so the UI can say a gap may be missing instead of showing an empty list as all clear.

| Gap id | Contributed by | Counts systems of the scope that have... | Link |
| --- | --- | --- | --- |
| `catalog.no-owner` | catalog | no owner team (no owner relation on the system) | the Systems list, filtered |
| `healthcheck.no-checks` | health checks | no enabled health-check assignment | the Systems list, filtered |
| `notification.no-alert-route` | notifications | nobody who would be told: no follow (not a mute) by a person, or by a team with a verified, enabled channel, on the system, a group above it (any depth) or on everything | the Systems list, filtered |

## My tasks

A task source declares the kinds it reports (`kinds: [{ id, label, actionLabel?, rank?, dueNoun? }]`, ids qualified by your plugin). Triage fills each task with the kind's `kindLabel`, `actionLabel`, `rank` (strip order) and `dueNoun` (a due countdown reads "Maintenance in 2 h"); a draft that names an undeclared kind is dropped and logged. The frontend keeps no table of task kinds.

`triageTaskSourceExtensionPoint` collects per-principal task sources. Unlike issue sources, a task source receives the principal and enforces its own access, usually with `filterAccessibleIds` and the manage rule:

| Source | Task kind | Who sees it |
| --- | --- | --- |
| maintenance | `maintenance_soon` (starts within 24 h) | `maintenance.manage` holders or team managers of the window |
| maintenance | `maintenance_upcoming` (next 3 windows within 7 days) | anyone who can read an affected system (`catalog.system.read` or a team grant); windows already shown as `maintenance_soon` are skipped |
| incident | `incident_needs_update` (no update for 1 h) | `incident.manage` holders or team managers of the incident |
| automation | `automation_failed` (failed run in 24 h) | `automation.manage` holders or team managers of the automation |
| catalog | `on_call` (the user is a user contact of the system labeled "On-Call") | users who can read the system (global rule or team grant) |
| triage | `follow_up` (systems the user acknowledged or snoozed) | the user themselves; built in, not an extension-point source |

`getMyTasks({ scope, environmentId })` resolves the Home scope like `getIssues`. With an environment, the directory's optional `listSystemIdsInEnvironment` (the catalog: systems assigned to it plus systems assigned to none) is intersected with the scope, and the result is handed to every source as `systemIds` (`null` = all) together with `environmentId`. Windows and on-call contacts have no environment of their own, so they follow their systems. The follow-ups come from the durable acknowledgement and snooze tables, so every pod answers the same. The frontend orders the strip follow-ups, maintenance, on-call, then the rest (`orderTasks`).

## Private systems and honest counts

`getIssues`, `getIssueCount` and `getMyTasks` intersect every result with the systems the caller can read, and a system name is returned only for a readable system. The catalog directory failing closes the view (nothing is shown) rather than opening it. `healthy.count` is the number of readable systems in scope with no problem in ANY source, including sources the caller cannot read; it is `null` when a source failed or a hidden problem cannot be attributed to a system. `getIssues` and `getMyTasks` also return `sourceLabels`, a source id to title map, so the UI can name a source the caller may not read.

## Team members without the issues rule

`getIssues`, `getIssueCount` and `getWall` declare `instanceAccess: { by: "parentRecord", type: catalog.system, action: "read", key: "systemStatuses" }`, and `getMyTasks` the same with `key: "systemTaskCounts"` (tasks per system id). The issues rule (`triage.issues.read`) is held globally, OR a user or application satisfies it through a team grant on a system. Such a caller is admitted and sees issues only for the systems its team grants let it read; a caller with neither the rule nor a team grant on any system is refused. Two halves enforce the same rule:

- The middleware strips every `systemStatuses` key (system id to issue verdict) whose system the caller may not read this way, and returns 403 to a caller with no team grant on any system.
- The handler narrows the groups, counts and healthy total, the wall tiles, and the tasks and follow-ups that name a system the same way (`issueScopeSystemIds` in `issue-scope.ts`, pinned per caller kind by `issue-scope.test.ts`, `service.test.ts` and `router-access.test.ts`). A task without a system (a failed automation run) is gated by its own source only. A caller that reads a system only through a global catalog rule, without the issues rule, does not see that system's issues.

Every per-source gate below still applies on top. The frontend gates every issue read with `useProcedureAccess(triageContract.getIssues)` (a `recordScoped` gate), never `useAccess(triageAccess.issues)`, so Home's "Needs attention", the system page header, the Systems list and the Home badge work for a team member with no global rules. `scripts/team-scoped-read-gates.test.ts` fails when a frontend gates a `parentRecord` read on its own rule held globally. The task strip (`getMyTasks`), the signed-in wall (`getWall`) and snooze follow the same gate, so a team member without the rule gets the queue, the task strip, the kiosk wall and snooze for the systems its teams can read.

```ts
// A team member with a viewer grant on system s1 and no global rules:
const out = await triageClient.getIssues({});
// out.groups and out.systemStatuses list s1 only.
```

## Guests

`getIssues` and `getIssueCount` are `public` procedures. An anonymous visitor passes when the Anonymous role holds `triage.issues.read` (capability "View problems", public-safe), and is served the guest view: the handler builds a guest principal from the Anonymous role's rules (`createGuestPrincipal`), so the normal gate applies with no team grants. Concretely:

- A source is read only when the Anonymous role holds that source's own rule (healthcheck status, incident read, and so on); a source it lacks is listed in `inaccessibleSources`.
- Systems are narrowed to the ones the Anonymous role may read that are not team-private (the directory's `listReadableSystemIds` answers it for a guest; without a directory a guest sees nothing).
- The scope is always `all`. Issue `detail` text, owner teams, acknowledgements (who is on it) and snoozes are removed from the answer.
- Everything personal stays signed-in only: `getMyTasks`, snooze, Home preferences and acknowledge.

## Acknowledge and snooze

When a source reports a change (`notifyChanged`), triage re-reads the global sources and deletes the acknowledgements of the reported systems that recovered or escalated, so a follow-up disappears with the recovery. The same pass runs for every system in the periodic sweep as a backstop. Both read and write the shared database, so any pod gives the same result.

- **Acknowledge** (`acknowledgeSystem` / `unacknowledgeSystem`) is shared and per system. Acknowledging is acting on a problem, so it is an OPERATE action: the caller needs the `triage.issues.operate` rule (capability "Acknowledge problems", Responder level) and READ access to the system (`parent` mode on `catalog.system`). A team editor or owner of the system passes through the team grant. The rule replaces the former `triage.acknowledgement.manage`. It stores the system's GLOBAL issue fingerprint and clears itself when the system recovers or escalates (a new source or a worse severity).
- **Snooze** (`snoozeSystem` / `unsnoozeSystem`) is personal, at most 7 days ahead, and also ends early on escalation. It only changes the caller's own Home, so it stays on the read rule (`triage.issues.read`), not on operate, and is decided per system like acknowledge (`parent` mode on `catalog.system`): the rule held globally or through a team grant on the system, plus read access to the system.

Both are rows in triage's own tables (`triage_acknowledgements`, `triage_snoozes`). Expired or stale rows are also swept by a recurring queue job (`triage-state-sweep`, every 15 minutes, one pod per tick through `scheduleRecurring`; see `sweep.ts`). The sweep deletes expired snoozes and the acknowledgements of systems that recovered or escalated, but only when every source read succeeded, so a failing source never wipes an acknowledgement. A deleted user's snoozes are removed on `auth.userDeleted`. A deleted system's acknowledgement and snoozes are removed by a `coreHooks.resourceDeleted` subscription (work-queue delivery, durable, once per cluster; `onHook` unsubscribes it when triage is uninstalled).

### Acknowledge on behalf of a user

`triageAcknowledgeExtensionPoint` hands a domain plugin `acknowledgeAs({ userId, systemId, note? })`. Triage runs it AS that user through its own `acknowledgeSystem` procedure, so the same authorization applies (a user who may not read the system is refused) and the acknowledge hook fires. The on-call plugin uses it when a page is acknowledged; it needs no host-level impersonation service. Call it from a handler or `afterPluginsReady`, never from `register`.

### Acknowledge hook

After an acknowledge is stored, `acknowledgeSystem` emits `triageHooks.systemAcknowledged` (id `triage.system.acknowledged`, from `@checkstack/triage-common`) once with `{ systemId, userId, userName, acknowledgedAt }` (ISO 8601). A domain plugin reacts by subscribing; triage knows none of them. An emit that fails is logged and never fails the acknowledge.

```ts
afterPluginsReady: async ({ onHook }) => {
  onHook({
    hook: triageHooks.systemAcknowledged,
    listener: async ({ systemId, userId }) => {
      // for example: acknowledge the open page of this system
    },
    options: { mode: "work-queue", workerGroup: "my-plugin-ack", staleAfterSeconds: "never" },
  });
},
```

## Responders on Home

`triageResponderExtensionPoint` takes a provider with `respondersOf({ systemIds })`, returning a `Map<systemId, Array<{ userId, name, others? }>>` of the people handling each system's current problems, most relevant first, plus an optional `order` (lower first, default 100). Several providers are merged per system: providers in that order, each one's own order inside, a user already named dropped. The first is the group's `responder` and every further distinct user counts as one of `others` (added to the first provider's own `others`). Home shows "Responder: <name>" under the owner team (it never replaces the team). A provider that throws names nobody; it is logged, not an error. Problems contributes a provider (see the problems developer guide).

## Home frontend

`@checkstack/triage-frontend` renders Home from these reads and the per-user Home preferences below.

| Piece | Reads | Notes |
| --- | --- | --- |
| `HomeTriagePage` (`HomeSectionSlot`, section `triage`, order 0, top band, owns Home's title) | `getIssues({ scope, environmentId, includeSnoozed })`, `getMyTasks`, `listProblems({ withoutSystem: true })` | Scope from `?scope=` (this visit only), else the saved scope (`getHomePreferences`), else the server default. Renders a skeleton until the saved scope resolves, and the scope switch only once the first answer lists the available scopes. Environment from `useGlobalScope()`. |
| `HomeIssueBadge` (`IaBadgeSlot`, node `home`) | `getIssueCount({ scope })` | Unacknowledged, not snoozed systems; glyph in the worst status. The scope is the SAVED one, never the URL's, and the query waits for it. |
| `TriageFaviconStatusSource` (`AppStatusSlot`) | the same `getIssueCount` query | Reports `worstStatus` under source id `triage`. |
| `HomePreferencesSynchronizer` (`ShellHeadlessSlot`) | `getHomePreferences`, `setHomePreferences` | Imports this browser's old localStorage scope once. |
| `HomeStateReporter` (`ShellHeadlessSlot`) | `getHomePreferences`, `setHomePreferences`, `recordHomeVisit` | Reports the saved layout (`useReportHomeLayout`) and the previous visit (`useReportHomeLastVisit`) to the shell and to sections such as Changed, and records a visit each time Home opens. |
| `CoverageGapsSection` (`HomeSectionSlot`, section `coverage-gaps`, lower band, order 400) | `getCoverageGaps` | One line of links; hidden at zero gaps or without read access. |

- **Acknowledge** uses `client.acknowledgeSystem.useGatedMutation({ gateInput: { systemId } })`, so the button only renders for users the contract's gate admits (operate rule plus read access to the system). **Snooze** is hidden for anonymous visitors. **Snooze** offers 1 h, 4 h, 24 h and "until tomorrow 9:00" (local time).
- Every query belongs to the triage plugin, so `TRIAGE_ISSUES_CHANGED` invalidates them through the signal auto-invalidator; the page also refetches every 60 s as a safety net.
- The problems render as ONE table (`TriageTable`): a row per group, worst first with acknowledged rows dimmed at the end, with State, System, Problems (up to three chips with the issue's environment name, then "+N", and "+N downstream"), Since ("unknown" when the start is not known), Owner (owning team, "(editor)" for an editor team, or "No owner" plus the catalog's Assign link from `TriageOwnerAssignSlot`, "Acked by X") and a primary button (`primaryTarget`: the open problem, else the incident, else the system). A row or its chevron (a `<button aria-expanded aria-controls>`) expands it inline into `TriageGroupDetails`: actions, downstream note, the issue list. With one or two groups the rows start expanded (`isRowExpanded`); the expanded state is local UI state keyed by system id. Below `md` the rows render as stacked cards.
- The verdict bar (`HomeVerdictBar`, pure model in `verdict.logic.ts`) counts the groups by worst tone in the shared buckets of `@checkstack/triage-common` (`TRIAGE_TONE_BUCKETS`, `countGroupsByTone`: error = Down, warn = Degraded, info = Watch), the same buckets the `dashboard.system-health` widget reads. Each count toggles a filter on the rows; the Up count links to the Systems area. It also renders `HomeVerdictWarningSlot` chips and `TriageSummarySlot` items, says what could not be checked in plain words and is never green while coverage is incomplete. The page reports Home's red state with `useReportHomeAttentionState` (any Down or Degraded group).
- Keyboard (`useHomeKeyboard`, pure rules in `keyboard.logic.ts`): `j`/`k` move a roving tabindex over the rows, `Enter` opens the primary target, `x` expands, `a` and `s` press the expanded row's real Acknowledge / Snooze button (so they obey the same gates), `?` opens the help. Inactive while typing, with a dialog open and with Ctrl, Cmd or Alt held.
- Column widths are data (`TRIAGE_TABLE_COLUMNS`), and the table gets a `min-width` from `tableMinWidth`, so it scrolls sideways instead of squeezing columns. The chevron rotation is the only transition and is off when `isLowPower`.

### Extend the Home table

Plugins extend the table from the frontend through three slots of `@checkstack/triage-common`, without triage knowing them:

| Slot | Context | Renders |
| --- | --- | --- |
| `TriageSummarySlot` (`triage.home.summary`) | `{ scope, environmentId }` | Extra items in the verdict bar, after the counts. |
| `TriageOwnerAssignSlot` (`triage.home.owner-assign`) | `{ systemId, systemName, visibleSystemIds }` | The "Assign" link next to "No owner". The catalog fills it and renders it only for callers who may manage the system, resolving access once over `visibleSystemIds`. Mounted for ownerless rows only. |
| `TriageGroupActionsSlot` (`triage.home.group-actions`) | `{ group }` (a `TriageGroup`) | Extra buttons in an expanded row, next to Acknowledge and Snooze. |
| `TriageGroupDetailSlot` (`triage.home.group-detail`) | `{ group }` | Extra content at the bottom of an expanded row. |

The row slots are mounted only for expanded rows, and their context is memoized per group (the `group` object keeps its reference while unchanged), so a filler re-renders only when its group changes. Keep fillers lean: no per-row queries. To add PROBLEMS to the table, do not use a slot: contribute an issue source through `triageIssueSourceExtensionPoint` (above), or a task through `triageTaskSourceExtensionPoint`.

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TriageGroupActionsSlot, type TriageGroupContext } from "@checkstack/triage-common";
import { Button } from "@checkstack/ui";

const PageOnCall = ({ group }: TriageGroupContext) => (
  <Button variant="secondary" size="sm">Page on-call for {group.systemName}</Button>
);

createSlotExtension(TriageGroupActionsSlot, {
  id: "oncall.page-from-home",
  component: PageOnCall,
});
```

```tsx
const issues = client.getIssues.useGatedQuery(
  { scope: requested, environmentId: globalScope.environmentId },
  { refetchInterval: 60_000 },
);
// A failed read is an error state, never "Nothing needs attention".
```

## Home preferences

The triage scope is saved per user, so it follows the user across browsers and the badge and favicon agree on every device. Home has no saved view: it stacks every `HomeSectionSlot` section.

```ts
// getHomePreferences (query) and setHomePreferences (mutation)
interface HomePreferences {
  scope: string | null;                         // `all` or a contributed id such as `catalog.teams`; null = the default applies
  hiddenSections: string[];                     // lower-band Home sections the user hid
  lastVisitAt: string | null;                   // ISO; stamped by recordHomeVisit
}
// getHomePreferences also returns `saved: boolean`; false = no scope chosen yet
// setHomePreferences input: every field optional, at least one required
interface SetHomePreferencesInput {
  scope?: string;
  hiddenSections?: string[];
}
// recordHomeVisit (mutation, no input) -> { previousVisitAt: string | null }
```

- Both procedures are `userType: "user"` with no access rule: every signed-in user reads and writes exactly their own row (keyed on the caller's id, never on input). The behavior is pinned by `home-preferences.test.ts` (own versus another user, non-user callers).
- Storage is `triage_home_preferences` (one Postgres row per user: nullable `scope`, `hidden_sections` jsonb, nullable `last_visit_at`), removed with the user (`userDeleted`).
- `recordHomeVisit` stamps `lastVisitAt` on the server and returns the visit before it (`planHomeVisit`). A visit within a minute of the stored one counts as the same visit (a reload does not shrink the "since your last visit" window). `hiddenSections` ids of top-band sections are ignored by the shell.
- Precedence on Home is a valid `?scope=` for that visit, else the saved value, else the default (`resolveEffectiveHomePreferences`). Only the scope switch saves; a link never does.
- The first signed-in load imports the old `checkstack.home.scope` localStorage value once when the server has nothing saved (`planHomePreferencesImport`, flag `checkstack.home.preferences-imported`), then removes it. localStorage is not read afterwards.
- Anonymous visitors have no saved preference; their choice lives in the URL.

## Wall screen and timelines

`triage.getWall` returns a wall snapshot for the signed-in caller: the same issues as `getIssues`, plus one tile per system in scope (problems first, at most 200) with a status strip of the last 6 hours (36 buckets of 10 minutes, the window aligned to 10 minutes so the shared cache stays warm). The frontend renders it when Home runs in kiosk mode (`/?kiosk`).

```ts
type WallSnapshot = {
  title: string;                // "My teams", "All systems", or the link name
  generatedAt: string;          // ISO timestamps throughout
  window: { from: string; to: string; buckets: number };
  kpis: { down: number; degraded: number; maintenance: number; up: number; nodata: number };
  tiles: Array<{
    key: string;                // the system id (signed in) or an opaque "t1" (wall link)
    name: string;
    status: StatusKind;
    since: string | null;
    issueCount: number;
    viaName: string | null;     // upstream system name when downstream of a shown system
    nextMaintenanceAt: string | null;
    heartbeat: Array<StatusKind | null>;
  }>;
  truncated: boolean;           // more than 200 systems in scope
  incomplete: boolean;          // a source or timeline failed to load
};
```

The strips come from `triageTimelineExtensionPoint`, so triage still imports no domain plugin:

```ts
interface TriageTimelineProvider {
  id: string; // local, e.g. "timeline"; triage sees "healthcheck.timeline"
  label: Text;
  /** Global read rule; a non-holder is gated per system like an issue source. */
  accessRule: AccessRule;
  resourceType?: string;
  readTimelines(args: {
    systemIds: string[];
    window: { from: Date; to: Date; buckets: number };
    environmentId: string | null;
    now: Date;
  }): Promise<Record<string, { buckets: Array<{ status: StatusKind | null; label?: string; explains?: boolean }>; nextMaintenanceAt?: string | null }>>;
}

env.getExtensionPoint(triageTimelineExtensionPoint).register(provider);
```

Health checks contribute the run strip (from `getBulkSystemHeartbeat`, see [data management](/checkstack/developer-guide/backend/healthchecks/data-management/)); maintenances contribute the hatched windows and the next maintenance within 24 hours. Triage merges them per bucket: a bucket a provider flags `explains` (maintenance does, its hatch explains a dip other providers report) wins, otherwise the worst status, otherwise no data. A provider that fails marks the snapshot `incomplete` instead of failing the wall.

## Wall links

A wall link is an anonymous, read-only, revocable URL that shows the wall for a FROZEN scope. It is a credential, so the design keeps its blast radius small:

| Procedure | Caller | Notes |
| --- | --- | --- |
| `createWallLink` | user with `triage.wall-link.manage` | Returns the token ONCE. AI-excluded: agents never mint credentials. |
| `listWallLinks` | same rule | Metadata only, never the secret or its hash. |
| `revokeWallLink` | same rule | Irreversible. |
| `getWallLinkSnapshot` | public (`triage.wall.read`, default + public) | `POST`; the token travels in the body. |

- **Token.** `ckwall_<linkId>_<secret>`. Only a SHA-256 hash of the secret is stored and compared in constant time. The frontend puts the token in the URL fragment (`/triage/wall#<token>`), so it never reaches access logs or a `Referer` header.
- **Frozen scope, authorized at create time.** `authorizeWallLinkScope` admits only an interactive user (not an application, a personal access token or an OAuth token). A `systems` scope must be a subset of the systems the creator can read (`directory.listReadableSystemIds`); a `teams` scope must be a subset of the creator's own teams. Every rejected id is reported at once.
- **Trusted reader.** `getTrustedWall` reads the frozen scope as the triage service principal and builds the snapshot with `revealIds: false`: tiles carry opaque keys and only names, statuses, durations, counts and strips. Issue titles, incident text, ids and team names never leave the server. The output is parsed through `WallSnapshotSchema`.
- **Creator re-validation at read time.** The scope is frozen, the creator's access is not. Each read resolves the creator's CURRENT view through `auth.enrichUserPrincipal` (a service-to-service procedure that returns roles, access rules and teams; the verdict is cached 60 s on the shared platform cache, key `wall-creator:<userId>`) and applies the pure `decideWallLinkAudience`: a `systems` scope is narrowed to what the creator can still read, a `teams` scope to the creator's teams that still exist and to readable systems. When nothing is left, or the creator is gone, the link is revoked and answers `unavailable`. When the readable set cannot be resolved, the read fails closed for that request without revoking.
- **Per-client limit on `unavailable`.** The link's own counter only covers links that exist, so the public endpoint also counts `unavailable` answers per client. The client key is a SHA-256 of the address resolved by `resolveClientIp` (same trusted-proxy setting as the rest of the platform). The count lives in `triage_wall_link_probes` (one row per hashed client and minute, one atomic upsert), so it holds across pods. Above `WALL_LINK_UNAVAILABLE_LIMIT_PER_MINUTE` (20) the endpoint answers `rate_limited` before it looks the token up. A recurring sweep deletes the rows after an hour.
- **Uniform failure.** A malformed token, an unknown id, a wrong secret, a revoked or an expired link all return `{ state: "unavailable" }`, so the endpoint does not reveal which links exist.
- **Rate limit and last use.** Each successful lookup runs one atomic `UPDATE` that rolls a fixed 60 s window, increments the count and sets `last_used_at`. Above `WALL_LINK_RATE_LIMIT_PER_MINUTE` (30) the read returns `{ state: "rate_limited", retryAfterSeconds }`.
- **Lifecycle.** Optional expiry (1 to 365 days); at most 100 active links per instance; a deleted user's links are revoked on `auth.userDeleted`.

The system picker of the create dialog reads `searchWallLinkSystems` (a search and a page of the caller's readable systems, name-sorted; the catalog implements `searchSystemNames` on the directory seam, with an in-memory fallback). It is not capped at the wall's 200 systems.

Incident issues carry the incident's `reference` (`INC-<n>`) on the issue, and a wall tile carries `incidentReference` (the most severe incident's reference, a public-safe field). Check issues get their `since` from one bulk query over the run history in `healthcheck-backend`.

Authorization that a mode cannot express (the scope subset check, the creator re-validation and the token check) is enforced in the handler, pinned by behavior tests in `wall-links.test.ts`, and documented with `accessNote` on `createWallLink` and `getWallLinkSnapshot`.

### Non-Home views

A wall link has a `view`: `home`, or the qualified id of a contributed view (`dashboards.dashboard`). Triage owns the token, expiry, limits, creator re-validation and the anonymous endpoint for every view, and imports no domain plugin. Contributed views register through `triageWallViewExtensionPoint`; the view owns the shape of its scope (the contract carries it as an open `{ kind, ... }` object) and its provider gives `authorizeCreate` (may this principal create a link for this scope and environment) and `read` (the payload, or `unavailable` with a `revoke` decision). The anonymous endpoint answers `{ state: "view", view: { view, title, generatedAt, payload } }`. See [dashboard wall snapshots](/checkstack/developer-guide/backend/dashboard-wall-snapshots/).

## Persisted ids

Every id a plugin contributes to triage is qualified `<pluginId>.<id>`: source ids, issue and task kinds, scopes, wall views, coverage gaps and timeline providers. The registries verify the prefix at registration, so a plugin cannot squat another plugin's id, and a duplicate throws naming both plugins. Three of them are stored: source ids inside the acknowledgement and snooze fingerprints, scope ids in the Home preferences, and wall-view ids on wall links. Migration `0006_qualify_persisted_ids.sql` rewrote the pre-1.0 values (for example `healthcheck` to `healthcheck.issues`, `teams` to `catalog.teams`, `dashboard` to `dashboards.dashboard`); it is idempotent. `scripts/triage-ids-qualified.test.ts` fails on an unqualified literal in a contributing plugin.

## State and scale

- Issues are derived on read from each owning plugin's durable tables. The per-source global result is cached on the SHARED platform cache (`createCachedScope`, key `source:<id>`, 15 s) and evicted on change, so every pod returns the same answer.
- Acknowledgements and snoozes live in Postgres.
- Home preferences live in `triage_home_preferences` (Postgres, one row per user), so every pod and every device returns the same answer.
- The per-client probe counters live in `triage_wall_link_probes` (Postgres), the creator verdict on the shared platform cache; nothing is pod-local.
- Wall links live in `triage_wall_links`. The per-link rate-limit window and `last_used_at` are updated in ONE atomic `UPDATE ... RETURNING` on that row, so the limit holds across every pod.
- Heartbeat strips are cached on the shared platform cache by healthcheck-backend (30 s, evicted with the system's status cache).
- The source registry and the 1 s signal debounce are pod-local, but they are derived at boot or pure timing, never a source of truth.
