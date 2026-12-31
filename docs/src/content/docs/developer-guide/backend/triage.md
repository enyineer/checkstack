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
  canReportDown: true, // may say Down; every other kind is Degraded at worst
  countsForVisitors: true, // changes the status on a public status page
});

export const MAINTENANCE_TRIAGE_KIND = defineTriageIssueKind({
  plugin: pluginMetadata,
  id: "maintenance",
  label: "Maintenance",
  reason: "Maintenance",
  demotes: ["healthcheck.check"], // check issues are expected during a maintenance
  demotedStatus: "maintenance", // the status demoted issues stand for (omit for a neutral demotion)
  countsForVisitors: true,
});
```

A kind changes the status visitors see on a public status page only when it sets `countsForVisitors: true`. Set it for a problem that says whether the service works right now (a failing check, an incident, a maintenance, a broken dependency). Leave it out for an internal signal, such as a missed SLO: signed-in pages show the issue, a status page ignores it.

Every served issue carries `kindLabel`, `kindReason` and, when its kind declares one, `primaryActionLabel`, so the frontend keeps no per-kind table. A draft may set another declared kind id; an undeclared id gets the plain `Other` / `Issue` words.

A draft carries the system, a stable `dedupeKey` (an incident id, a check `configurationId:environmentId`, an objective id), a `severity` (`critical` | `error` | `warn` | `info`, where `info` is what every screen calls "Watch"), a `title`, and optionally `kind`, `status` (a Porcelain `StatusKind`), `detail`, `since`, `environmentId`, `foldedCount` / `foldedUnit`, `href` and `problemHref` with the qualified `accessRule` their target needs, `relatedIncidentId`, `causedBySystemId` and `gateResourceId`.

Give an issue ONE row per underlying condition and a title a person can read, never a raw field path. The anomaly source folds every anomalous metric of one check and environment into one issue ("Response time above normal", or "3 metrics unusual") with the detail "observed 412 ms vs normal 300 ms". Fill `since` from durable data (a check's failing streak, an anomaly's start) so it stays stable across polls; an issue without it reads "since now" on every read.

`problemHref` is the page of the OPEN problem behind the issue (the problems platform opens one for a confirmed anomaly and a failing check). Resolve it with `findActiveMany` on your problem handle, one batched call per read, never one lookup per issue; it returns a `Map` keyed by the dedupe key, so look each draft up with the handle's `dedupeKeyOf({ key })`. Home's primary click target is `problemHref`, then the incident, then the system. There is no global "read problems" rule: a problem is readable per kind, so set `accessRule` to the rule the kind's gate names (the anomaly feed rule, the health status rule).

### Issues that span systems

An open incident affects several systems. `getIssues` answers it once in `spanningIssues`, next to the per-system `groups`: its kind label, severity in the source's words (`severityLabel`), title, reference, link, `updatedAt`, up to three affected systems the caller can read plus `systemCount`, and whether one of them is in the scope shown (`inScope`). The per-system issue points at it with `spanningId`. The worst urgent ones outside the scope come along with `inScope: false`, and `outsideScope` does not count them again. A source takes part by declaring its issue kind with `spansSystems: true` and by filling `severityLabel` and `updatedAt` on its drafts.

```ts
const { groups, spanningIssues } = await client.getIssues({ scope: "teams" });
// spanningIssues[0]: { title: "Checkout payments failing", severityLabel: "Critical", systemCount: 5, inScope: true, ... }
```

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
  label: "without owning team", // a Text; follows the count: "2 without owning team"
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
| maintenance | `maintenance.soon` (starts within 24 h) | `maintenance.maintenance.manage` holders or team managers of the window |
| maintenance | `maintenance.upcoming` (next 3 windows within 7 days) | anyone who can read an affected system (`catalog.system.read` or a team grant); windows already shown as `maintenance.soon` are skipped |
| incident | `incident.needs-update` (no update for 1 h) | `incident.incident.operate` holders, or a team with the Responder role or higher on the incident |
| automation | `automation.failed` (failed run in 24 h) | `automation.automation.manage` holders or team managers of the automation |
| on-call | `oncall.on-call` (the user is on call for the system now) | users who can read the system (global rule or team grant) |
| triage | `triage.follow-up` (systems the user acknowledged or snoozed) | the user themselves; built in, not an extension-point source |

`getMyTasks({ scope, environmentId })` resolves the Home scope like `getIssues`. With an environment, the directory's optional `listSystemIdsInEnvironment` (the catalog: systems assigned to it plus systems assigned to none) is intersected with the scope, and the result is handed to every source as `systemIds` (`null` = all) together with `environmentId`. Windows and on-call shifts have no environment of their own, so they follow their systems. The follow-ups come from the durable acknowledgement and snooze tables, so every pod answers the same. The frontend orders the strip follow-ups, maintenance, on-call, then the rest (`orderTasks`).

## Acknowledge and snooze

When a source reports a change (`notifyChanged`), triage re-reads the global sources and deletes the acknowledgements of the reported systems that recovered or escalated, so a follow-up disappears with the recovery. The same pass runs for every system in the periodic sweep as a backstop. Both read and write the shared database, so any pod gives the same result.

- **Acknowledge** (`acknowledgeSystem` / `unacknowledgeSystem`) is shared and per system. Acknowledging is acting on a problem, so it is an OPERATE action: the caller needs the `triage.issues.operate` rule (capability "Acknowledge problems", Responder level) and READ access to the system (`parent` mode on `catalog.system`). A team editor or owner of the system passes through the team grant. It stores the system's GLOBAL issue fingerprint and clears itself when the system recovers or escalates (a new source or a worse severity).
- **Snooze** (`snoozeSystem` / `unsnoozeSystem`) is personal, at most 7 days ahead, and also ends early on escalation. It only changes the caller's own Home, so it stays on the read rule (`triage.issues.read`), not on operate, and is decided per system like acknowledge (`parent` mode on `catalog.system`): the rule held globally or through a team grant on the system, plus read access to the system.

Both are rows in triage's own tables (`triage_acknowledgements`, `triage_snoozes`). Expired or stale rows are also swept by a recurring queue job (`triage-state-sweep`, every 15 minutes, one pod per tick through `scheduleRecurring`; see `sweep.ts`). The sweep deletes expired snoozes and the acknowledgements of systems that recovered or escalated, but only when every source read succeeded, so a failing source never wipes an acknowledgement. A deleted user's snoozes are removed through `env.onUserDeleted`. A deleted system's acknowledgement and snoozes are removed by a `coreHooks.resourceDeleted` subscription (work-queue delivery, durable, once per cluster; `onHook` unsubscribes it when triage is uninstalled).

### Acknowledge on behalf of a user

`triageAcknowledgeExtensionPoint` hands a domain plugin `acknowledgeAs({ userId, systemId, note? })`. Triage runs it AS that user through its own `acknowledgeSystem` procedure, so the same authorization applies (a user who may not read the system is refused) and the acknowledge hook fires with `source: "alert"`. The on-call plugin uses it when a page is acknowledged; it needs no host-level impersonation service. Call it from a handler or `afterPluginsReady`, never from `register`.

### Acknowledge hook

After an acknowledge is stored, `acknowledgeSystem` emits `triageHooks.systemAcknowledged` (id `triage.system.acknowledged`, from `@checkstack/triage-common`) once with `{ systemId, userId, userName, acknowledgedAt, source }` (ISO 8601). `source` is `home` for the Acknowledge button and `alert` when a plugin called `acknowledgeAs` because one of its own alerts was answered: react to `home` only when you treat the hook as an answer to everything on the system. A domain plugin reacts by subscribing; triage knows none of them. An emit that fails is logged and never fails the acknowledge.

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

- **Acknowledge** uses `client.acknowledgeSystem.useGatedMutation({ gateInput: { systemId } })`, so the button only renders for users the contract's gate admits (operate rule plus read access to the system). **Remind me later** (`snoozeSystem`) is hidden for anonymous visitors and offers 1 h, 4 h, 24 h and "until tomorrow 9:00" (local time).
- Every query belongs to the triage plugin, so `TRIAGE_ISSUES_CHANGED` invalidates them through the signal auto-invalidator; the page also refetches every 60 s as a safety net.
- **One list.** `buildAttentionRows` turns `groups` and `spanningIssues` into the rows of `TriageTable`: an issue that spans systems (an open incident) has ONE row, a system has a row when it has a problem of its own, and a system whose only problems are listed spanning issues is shown inside their row. Rows are worst first; rows somebody acknowledged go to the closed group "Being handled" (`Disclosure`). Columns: Status, Name, Problems (up to three chips, then "+N", and "+N downstream"), Owning team (with the catalog's Assign link from `TriageOwnerAssignSlot` and "X is handling it"), Since and a primary button (`rowTarget`). A row or its chevron expands it inline into `TriageGroupDetails` or `IncidentRowDetails`. With one or two rows they start expanded (`isRowExpanded`); the expanded state is local UI state keyed by row id. Where the table does not fit, the rows render as cards.
- The verdict bar (`HomeVerdictBar`, pure model in `verdict.logic.ts`) says one sentence about the open rows (`attentionText`), what lies outside the scope, and per state a filter when there is more than one state. It also renders `HomeVerdictWarningSlot` chips and `TriageSummarySlot` items, says what could not be checked in plain words and is never green while coverage is incomplete. The page reports Home's red state with `useReportHomeAttentionState` (anything listed is Down or Degraded).
- Keyboard (`useHomeKeyboard`, pure rules in `keyboard.logic.ts`): `j`/`k` move a roving tabindex over the rows, `Enter` opens the primary target, `x` expands, `a` and `s` press the expanded row's real Acknowledge / Remind me later button (so they obey the same gates), `?` opens the help. Inactive while typing, with a dialog open and with Ctrl, Cmd or Alt held.
- Column widths are data (`TRIAGE_TABLE_COLUMNS`), and the table gets a `min-width` from `tableMinWidth`, so it scrolls sideways instead of squeezing columns. The chevron rotation is the only transition and is off when `isLowPower`.

### Extend the Home table

Plugins extend the table from the frontend through these slots of `@checkstack/triage-common`, without triage knowing them:

| Slot | Context | Renders |
| --- | --- | --- |
| `TriageSummarySlot` (`triage.home.summary`) | `{ scope, environmentId }` | Extra items in the verdict bar, after the counts. |
| `TriageNoSystemsSlot` (`triage.home.no-systems`) | none | The card Home shows in place of the verdict before the first system exists. The catalog fills it. Without a filler Home says in one line that there are no systems yet. |
| `TriageOwnerAssignSlot` (`triage.home.owner-assign`) | `{ systemId, systemName, visibleSystemIds }` | The "Assign" link next to "No owning team". The catalog fills it and renders it only for callers who may manage the system, resolving access once over `visibleSystemIds`. Mounted for ownerless rows only. |
| `TriageGroupActionsSlot` (`triage.home.group-actions`) | `{ group }` (a `TriageGroup`) | Extra buttons in an expanded row, next to Acknowledge and Remind me later. |
| `TriageGroupDetailSlot` (`triage.home.group-detail`) | `{ group }` | Extra content at the bottom of an expanded row. |

The row slots are mounted only for expanded rows, and their context is memoized per group (the `group` object keeps its reference while unchanged), so a filler re-renders only when its group changes. Keep fillers lean: no per-row queries. To add PROBLEMS to the table, do not use a slot: contribute an issue source through `triageIssueSourceExtensionPoint` (above), or a task through `triageTaskSourceExtensionPoint`.

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TriageGroupActionsSlot, type TriageGroupContext } from "@checkstack/triage-common";
import { Button } from "@checkstack/ui";

const PageOnCall = ({ group }: TriageGroupContext) => (
  <Button variant="secondary" size="sm">Alert the people on call for {group.systemName}</Button>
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

## Inside the platform

To change the platform itself, read [Triage internals](/checkstack/developer-guide/internals/triage/).
