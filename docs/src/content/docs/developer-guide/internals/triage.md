---
title: "Triage internals"
description: "How triage groups, gates and stores issues: aggregation, guests, acknowledgements, Home preferences and wall links."
---

This page is for people who change the triage plugin. To contribute to Home from a plugin, read [Triage](/checkstack/developer-guide/backend/triage/).

## The system directory

Names, links and owners of systems come from ONE plugin, the catalog. It registers with `triageSystemDirectoryExtensionPoint` from `@checkstack/triage-backend-api/host`; a second contributor fails its boot, naming both plugins.

```ts
interface TriageSystemDirectory {
  systemsListHref?: string; // the page coverage-gap links point to
  describeSystems(args: { systemIds: string[] }): Promise<TriageSystemDescription[]>;
  countReadableSystems?(args: { principal: AuthUser }): Promise<number | null>;
  /** Every system id the principal can read (null = cannot read systems). */
  listReadableSystemIds?(args: { principal: AuthUser }): Promise<string[] | null>;
  /** Systems assigned to the environment, plus those assigned to none. */
  listSystemIdsInEnvironment?(args: { environmentId: string }): Promise<string[]>;
  /** Systems the given teams own or edit (a wall link's team scope). */
  listSystemIdsForTeams?(args: { teamIds: string[] }): Promise<string[]>;
  searchSystemNames?(args: {
    systemIds: string[];
    query: string;
    limit: number;
    offset: number;
  }): Promise<{ systems: Array<{ id: string; name: string }>; total: number }>;
}
```

A deleted system is announced by `coreHooks.resourceDeleted`, not by the directory.

## Aggregation rules

`computeSystemIssues` (pure, in `aggregate.ts`) turns the gated drafts into per-system issue lists:

1. **Merge**: drafts with the same issue id collapse into one (worst severity, summed `foldedCount`).
2. **Folding**: for each kind that `absorbs` others (an open incident absorbs check issues), issues of the absorbed kinds fold into the worst issue of the absorbing kind (`foldedIssueIds`, `foldedCount` adds up, unit `alerts`). An issue worse than the target is not folded, so a minor incident never hides a down check. Kinds nobody absorbs (SLO, anomaly, streams) stay separate rows.
3. **Downstream folding**: a system whose only issues name an upstream cause (`causedBySystemId`, set by the dependency source) caused by upstream systems that are in the list with a problem of their own is listed under the first such upstream's `downstreamSystemIds` and `downstream` (with its own `status` and `since`) instead of as its own group. It still has a status, so read statuses with `verdictsFromGroups`, which includes the folded systems, and never from `groups` alone. In a cycle where both sides only have dependency issues, neither is a root, so nothing is hidden.
4. **Expected issues**: while an issue of a kind that `demotes` others is on the system (an in-progress maintenance demotes check issues), the demoted issues become `info` with status `maintenance` and `expectedDuringMaintenance: true`. They are still shown, never hidden.

Groups sort unacknowledged first, then by worst severity, issue count, oldest `since` and name.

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

## Home preferences

The triage scope is saved per user, so it follows the user across browsers and the badge and favicon agree on every device. Home has no saved view: it stacks every `HomeSectionSlot` section.

```ts
// getHomePreferences (query) and setHomePreferences (mutation)
interface HomePreferences {
  scope: string | null;                         // a scope id such as `catalog.teams`, or `all`; null = the server default applies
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
- Storage is `triage_home_preferences` (one Postgres row per user: nullable `scope`, `hidden_sections` jsonb, nullable `last_visit_at`), removed with the user (`env.onUserDeleted`).
- `recordHomeVisit` stamps `lastVisitAt` on the server and returns the visit before it (`planHomeVisit`). A visit within a minute of the stored one counts as the same visit (a reload does not shrink the "since your last visit" window). `hiddenSections` ids of top-band sections are ignored by the shell.
- Precedence on Home is a valid `?scope=` for that visit, else the saved value, else the default (`resolveEffectiveHomePreferences`). Only the scope switch saves; a link never does.
- Anonymous visitors have no saved preference; their choice lives in the URL.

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
- **Lifecycle.** Optional expiry (1 to 365 days); at most 100 active links per instance; a deleted user's links are revoked through `env.onUserDeleted`.

The system picker of the create dialog reads `searchWallLinkSystems` (a search and a page of the caller's readable systems, name-sorted; the catalog implements `searchSystemNames` on the directory seam, with an in-memory fallback). It is not capped at the wall's 200 systems.

Incident issues carry the incident's `reference` (`INC-<n>`) on the issue, and a wall tile carries `incidentReference` (the most severe incident's reference, a public-safe field). Check issues get their `since` from one bulk query over the run history in `healthcheck-backend`.

Authorization that a mode cannot express (the scope subset check, the creator re-validation and the token check) is enforced in the handler, pinned by behavior tests in `wall-links.test.ts`, and documented with `accessNote` on `createWallLink` and `getWallLinkSnapshot`.

### Non-Home views

A wall link has a `view`: `home`, or the qualified id of a contributed view (`dashboards.dashboard`). Triage owns the token, expiry, limits, creator re-validation and the anonymous endpoint for every view, and imports no domain plugin. Contributed views register through `triageWallViewExtensionPoint`; the view owns the shape of its scope (the contract carries it as an open `{ kind, ... }` object) and its provider gives `authorizeCreate` (may this principal create a link for this scope and environment) and `read` (the payload, or `unavailable` with a `revoke` decision). The anonymous endpoint answers `{ state: "view", view: { view, title, generatedAt, payload } }`. See [dashboard wall snapshots](/checkstack/developer-guide/backend/dashboard-wall-snapshots/).

## Persisted ids

Every id a plugin contributes to triage is qualified `<pluginId>.<id>`: source ids, issue and task kinds, scopes, wall views, coverage gaps and timeline providers. The registries verify the prefix at registration, so a plugin cannot squat another plugin's id, and a duplicate throws naming both plugins. Three of them are stored: source ids inside the acknowledgement and snooze fingerprints, scope ids in the Home preferences, and wall-view ids on wall links. `scripts/triage-ids-qualified.test.ts` fails on an unqualified literal in a contributing plugin.

## State and scale

- Issues are derived on read from each owning plugin's durable tables. The per-source global result is cached on the SHARED platform cache (`createCachedScope`, key `source:<id>`, 15 s) and evicted on change, so every pod returns the same answer.
- Acknowledgements and snoozes live in Postgres.
- Home preferences live in `triage_home_preferences` (Postgres, one row per user), so every pod and every device returns the same answer.
- The per-client probe counters live in `triage_wall_link_probes` (Postgres), the creator verdict on the shared platform cache; nothing is pod-local.
- Wall links live in `triage_wall_links`. The per-link rate-limit window and `last_used_at` are updated in ONE atomic `UPDATE ... RETURNING` on that row, so the limit holds across every pod.
- Heartbeat strips are cached on the shared platform cache by healthcheck-backend (30 s, evicted with the system's status cache).
- The source registry and the 1 s signal debounce are pod-local, but they are derived at boot or pure timing, never a source of truth.
