# Discovery: teams, resource access (RLAC) and the "system as the unit" idea

Read-only discovery. Everything below was traced in code on branch
`claude/checkstack-design-navigation-2c2c1a`. Paths are relative to the repo root.
"Unsure" is said explicitly where I did not trace to the end.

Short version of the situation: the engine is a clean, generic, per-resource
ReBAC store. Systems are NOT the unit of team access today. Each resource type
carries its own grants, and only some child types are derived from the parent
system (and only for reads and for creation). That mismatch is the root of most
"team member gets permission denied" reports. There are also frontend gates that
only look at global rules, and an AI/MCP gate that ignores team grants entirely.

---------------------------------------------------------------------------

## 1. The model today

### 1.1 Storage and relations

- One table, `relation_tuple`: `(objectType, objectId, relation, subjectType, subjectId)`
  (`core/auth-backend/src/schema.ts`, store in
  `core/auth-backend/src/relation-tuple-store.ts`).
- Relations (`relation-tuple-store.ts:30`): `viewer`, `editor`, `owner`, `creator`.
  - `viewer`: team may READ the object. `editor`: READ + MANAGE. `owner`: the single
    owning team, implies editor (`READ_RELATIONS` / `MANAGE_RELATIONS`, lines 32-33).
  - `creator` lives only on the TYPE object (`objectId = "*"`, `TYPE_OBJECT_ID`):
    "members of this team may create new objects of this type".
  - Privacy marker: tuple `(object, "private", public:*)` closes the global RBAC
    path for that object. Absence = globally readable (default).
- Decision function `evaluateAccess` (`relation-tuple-store.ts:53-84`), the heart of it:
  1. private marker present -> only team grants count (no grants = nobody).
  2. not private + NO team grants -> the caller's GLOBAL verdict (default-open).
  3. not private + grants exist + caller has global -> allow.
  4. not private + grants exist, no global -> caller needs a team relation that
     satisfies the action (read: viewer/editor/owner; manage: editor/owner).
  Consequence worth stating: a team grant is purely ADDITIVE for someone without
  the global rule, and never RESTRICTIVE unless the object is private. The doc
  calls this "grant controls who can CHANGE a resource, read stays global".
- Team membership only: `resolveUserTeamIds` (`core/auth-backend/src/router.ts:2338`)
  reads `user_team` / `application_team`. Team MANAGERS who are not members hold
  no grants (managers manage membership only; `getMyManagingTeams` etc. are
  member-based too, router.ts:2736).
- Applications (API keys) are team members too (same function).

### 1.2 Who can grant, and the UI that does it

- Grant write path: `writeRelation` / `removeRelation` / `setObjectPublic`
  (`core/auth-common/src/rpc-contract.ts:1495-1590`). Gate: `access: [auth.teams.manage]`
  + `instanceAccess.objectRef`: the global admin override OR "caller can MANAGE the
  named object". Verdict helper `canEditObjectAccess` (`router.ts:2457-2500`):
  `auth.teams.manage` admin, OR the object's own `<type>.manage` global rule on a
  non-private object, OR membership of a team with editor/owner on it. A read-only
  team cannot elevate.
- UI: `TeamAccessEditor` (`core/auth-frontend/src/components/TeamAccessEditor.tsx`),
  shown on resource pages as "Who can change this". It collapses 4 relations into 2
  checkboxes: Manage (editor) vs Read-only (viewer); `owner` renders as Manage
  (line ~120 `canManage: t.relation !== "viewer"`). Plus a "Private to teams" toggle.
  New team defaults to editor (line 168-176). A summary sentence explains the model.
- Where it appears: system hub Settings tab "Ownership and access"
  (`core/catalog-frontend/src/components/system-hub/SystemSettingsTab.tsx:258`),
  incident/maintenance detail, health-check editor, SLO editor, dashboards sharing,
  streams, secrets, status pages, automations (grep of `TeamAccessEditor`).
- Team page: `/settings/access/teams` (`core/auth-common/src/routes.ts:44-95`,
  `TeamsTab.tsx`, `TeamResourceGrantsEditor.tsx`, `TeamCreateGrantsEditor.tsx`).
  Create/delete team = `auth.teams.manage` only (`rpc-contract.ts:1244,1287`). Team
  manager can edit members/managers/details. "Add a grant by name" on the Teams
  page uses `searchResources` which is `auth.teams.manage` only (`rpc-contract.ts:510-518`).
- Bulk: `ScopeToTeamAction` / `BulkScopeToTeamAction` ("Scope to team").
- Create-time ownership: `TeamOwnershipPicker` (`TeamOwnershipPicker.tsx:60-195`)
  lists the caller's teams; when the resource has a parent (incident for systems,
  SLO for system, dashboard for system) it restricts to teams that manage ALL
  selected parents via `getMyManagingTeams` (`router.ts:2736-2790`). Team is required
  when the caller lacks the global manage rule (otherwise the object would be
  uneditable by its creator).

### 1.3 Creation authorization (`create` mode)

`autoAuthMiddleware` (`core/backend-api/src/rpc.ts:632-735`) calls
`auth.authorizeCreate` (`router.ts:2920-3030`):
- global manage rule: create globally or for any team;
- parent gate (`create.parent`, e.g. MANAGE on the system): authorized, owning team
  must be a team the caller belongs to; auto-picked when exactly one,
  `OWNER_TEAM_REQUIRED` if several, none = ownerless object only if the caller is
  in no team;
- sibling gate (`alsoAcceptCreatorOf`): `creator` grant on a sibling type;
- else: the caller's teams that hold the type-level `creator` grant.
After the handler, the middleware writes the `owner` tuple for the new id
(`rpc.ts:~820-840`; non-atomic, comment says a failed owner write leaves an ownerless
resource).
Type-level `creator` grants are admin-only (`setCreateGrant`, `auth.teams.manage`).

### 1.4 How the middleware resolves access (modes)

All in `core/backend-api/src/rpc.ts` (`autoAuthMiddleware`, ~line 207+):
- No `instanceAccess` or `{ global: true }`: caller must hold the GLOBAL rule
  (`rpc.ts:232-240, 345-380`). A team-scoped user with no global rule gets 403.
  `logGatingDrift` logs it in dev.
- `idParam`: `checkResourceAccessViaS2S` -> `auth.check` -> `evaluateAccess` on the
  rule's OWN resource type, keyed `qualifyResourceType(pluginId, rule.resource)`
  (`rpc.ts:440-505`). A missing id fails closed unless global.
- `listKey` / `recordKey`: post-filter through `auth.listAccessibleObjectIds`
  (`rpc.ts:854-1030`, `resolveReadableIdsForRule` 1318); a caller with neither global
  nor any team grant gets a categorical 403 (`resourceScopeDenied`, ~1495).
- `parentScope`: the per-id decision is made against the PARENT type (e.g.
  `catalog.system`), with the parent's global rule `${parentType}.${action}`
  (`rpc.ts:511-575`, post-filter variant ~1035-1125). NOTE: the endpoint's own rule
  is NOT enforced globally for parentScope (it is an instance rule, not in
  `globalOnlyRules`), despite the comment at `rpc.ts:508-510`. So system access alone
  opens e.g. `slo.getObjectivesForSystem` without `slo.slo.read`.
- `typeScoped`: global rule OR ANY team grant of that type (incl. `creator`)
  (`rpc.ts:411-435`, `hasAnyTypeGrant` store 258-300).
- `create` (+`parent`, `alsoAcceptCreatorOf`), `bulkManage`, `objectRef`: see 1.3 and
  rlac.md.
- Anonymous callers: only the Anonymous role's rules and only non-private objects
  (`filterPublicObjectIds`, `isAllPublicForAnonymous`, `rpc.ts:1400-1470`).
- `auth.listAccessibleObjectIds` = `tupleStore.listAccessibleObjectIds`
  (`relation-tuple-store.ts:126`) = batch `evaluateAccess` over candidate ids.
- `isInAnyTeam` (`router.ts:416-431` in `getMyAccessRules`): member OR manager of any
  team. Only used for sidebar visibility of the Teams page
  (`core/frontend/src/components/Sidebar.logic.ts:85-130`,
  `AccessSettingsPage.tsx:101-106` `canReadTeams={isInAnyTeam || ...}`).
- Frontend mirrors (`core/auth-frontend/src/lib/AuthAccessApi.ts`):
  `useAccess` (33, global only), `useSurfaceAccess` (110), `useRouteAccess` (121),
  `useResourceAccess` (173), `useProcedureAccess` (247). Team verdicts come from
  `myManageableTypes` (`router.ts:2879`, store `manageableTypesForTeams`
  `relation-tuple-store.ts:308`: relations creator/editor/owner ONLY, no viewer),
  `listMyAccessibleResources`, `canCreate`.

### 1.5 Which types are team-scopable

Types registered through `resourceType(...)` in `*-common/src/access.ts`:

| Type key (grant key) | Source |
|---|---|
| `catalog.system`, `catalog.group`, `catalog.environment` | `core/catalog-common/src/access.ts:12-14` |
| `healthcheck.healthcheck` (NOT `.configuration`) | `core/healthcheck-common/src/access.ts:24` |
| `incident.incident` | `core/incident-common/src/access.ts:10` |
| `maintenance.maintenance` | `core/maintenance-common/src/access.ts:10` |
| `slo.slo` | `core/slo-common/src/access.ts:10` |
| `dashboards.dashboard` | `core/dashboards-common/src/access.ts:9` |
| `logstream.stream`, `metricstream.stream`, `tracestream.stream` | each `*-common/src/access.ts` |
| `telemetry.source` | `core/telemetry-common/src/access.ts:18` |
| `automation.automation` | `core/automation-common/src/access.ts:11` |
| `status-page.page` (plugin id: verify) | `core/status-page-common/src/access.ts:10` |
| `secrets.secret` | `core/secrets-common/src/access.ts:11` |

NOT team-scopable types (no `resourceType`): anomalies (`anomaly_feed` rule only),
dependencies (`dependency.dependency` rule, `dependency.map`), triage, notification
subscriptions, integrations, announcements. They only inherit via `parentScope`
on `catalog.system` (or a health-check config) or are global.
Conformance test: `core/backend/src/plugin-manager/instance-access-contract-conformance.test.ts`
(checks every contract is boot-valid and every parent type is team-scoped
somewhere). It validates form, not that every child of a system is reachable from
the system.

---------------------------------------------------------------------------

## 2. Per resource type: own grants or derived from the system?

Legend: OWN = scoped on its own grants (`idParam`/`listKey` on its own type).
DERIVED = decision made on `catalog.system` (`parentScope`). GLOBAL = only the global
rule. READ and WRITE listed separately because they differ.

| Thing | Read | Create | Update / delete / manage | Gap for "team owns S" |
|---|---|---|---|---|
| System | OWN (`listKey`/`idParam`) | creator grant or global | OWN (`idParam: "id"`) | baseline |
| System contacts/links/groups/environments | DERIVED via the system's own id (`idParam: systemId` on system rule) | | system manage | fine |
| Health check config | OWN (`getConfigurations` `listKey`) and a handler OR over "assigned to a system I can read" (`getConfiguration`, `getConfigurationAssignments`, `assignment-access.ts`) | `createConfiguration` OWN `create` mode; `createAndAssign` DERIVED (system manage) | `updateConfiguration`, `delete`, `pause`, `resume`: OWN only (`healthcheck rpc-contract.ts:382-450`) | See G2: system managers can attach/detach (`associateSystem` DERIVED manage, 662-672) but not edit a config they did not get a grant on; `createAndAssign` makes an ownerless config (docstring ~695-703) |
| Health status/history/heartbeats | DERIVED (`parentScope` read on system; bulk `recordKey`) | | | fine; `getHistory`/`getRunStats` are `global: true` (860, 923) |
| Detailed run history | handler: OWN manage OR system manage (`history-access.ts`) | | | good model, already "system-centric" |
| Incident | list/get: OWN grants (`listKey`, `idParam: id`, incident `rpc-contract.ts:86-147`); per-system read: DERIVED (`getIncidentsForSystem`, bulk) | DERIVED: `create.parent` system manage (268-275) | OWN (`idParam: id/incidentId`, 283-425); `bulkManage` OWN | G1. System ownership gives create but not manage of incidents others created |
| Maintenance | same as incident (`maintenance rpc-contract.ts:65-486`) | DERIVED `create.parent` (299) | OWN | G1 |
| SLO | `listObjectives`: `global:true` + handler filter by system and objective (`slo router.ts:58-80`); `getObjective`, `getDowntimeEvents`, `getDailySnapshots`: OWN (`idParam id/objectiveId`); `getObjectivesForSystem`, achievements: DERIVED | DERIVED `create.parent` (167) | OWN (`idParam: id`) | G1; `getStreaks`, `getRecentMilestones` are `global: true` (297, 335) |
| Anomalies | `getAnomalies`/`getAnomalyBaselines`: `idParam: systemId` but on the NON-scoped `anomaly.anomaly_feed` type = effectively GLOBAL (`anomaly rpc-contract.ts:172-173, 264-265`; own comment at 347); `listAnomaliesPage`, `getAnomalyCounts`: `global: true` (209, 224) | n/a | `suppressAnomaly`/`unsuppress`: `idParam: systemId` on non-scoped type = GLOBAL manage (451, 475); config: DERIVED on the health-check config or on the system (`updateAnomalyAssignmentConfig` system manage 374-380; `updateAnomalyConfig` config manage 320-326) | G3 (read not system-scoped, possibly leaks private systems), G4 (no team manage of suppression) |
| Dependencies | `listSystemDependencies`: `idParam: systemId` on `dependency.dependency` type (not team-scoped) = effectively GLOBAL read, edges filtered to readable endpoints in handler (`dependency-backend router.ts:85-108`); map: global `dependency.map` | DERIVED `createDependency` parentScope source system manage (134-140) | DERIVED update/delete (160-191) | OK for write, read of the system-level lists needs global rule |
| Dashboards (system dashboards) | `listDashboards` global + handler `canViewDashboard`; `listDashboardsForSystem` DERIVED; `getDashboard` `global: true` (85, handler narrowing) | `create.parent` system manage | OWN (`idParam: id`) | G1 pattern |
| Log / metric / trace streams | OWN (`listKey`, `idParam`) | OWN `create` mode (creator grant) | OWN | G5: NOT derived from the system at all. `listStreamsForSystem` is a post-filter on each stream's OWN grants (logstream `rpc-contract.ts:254-263`). Stream read is not a default rule, so a team that owns S sees none of S's linked streams unless it also holds a grant on each stream. |
| Telemetry sources | OWN | creator | OWN | not system related |
| Automations | OWN (`listKey`, `idParam`); `listRunsForSystem` OWN post-filter (305-308) | OWN `create` | OWN | G5. `automation.read` is not default and automations are not linked to systems in the grant model. |
| Status pages | OWN (`listKey`, `idParam id`) | OWN `create` | OWN | pages reference systems but no derived scope. Published endpoints `global:true` (public). |
| Notification subscriptions | per-user, `access: []`; subscribing to a system-tied group is answered NOT_FOUND unless the caller can READ that resource; delivery re-checks read (notification contract `rpc-contract.ts:188-210`) | | | No notion of "notify my team about its systems" (unsure: grep found no team-based routing in notification-backend) |
| Triage (Home) | `getIssues` etc.: rule `triage.issues` (default, GLOBAL); rows narrowed to readable systems via `listReadableSystemIds` (`catalog-backend/src/triage-scope.ts`, `triage-backend/src/service.ts:478-620`) | | acknowledge: DERIVED parentScope | Has a "My teams" scope = systems the teams OWN/EDIT (`triage-scope.ts:62-82`). This is already a system-centric team concept. |

### Gaps found in section 2 (evidence)

G1. Incidents, maintenances, SLOs and dashboards of system S are managed by their OWN
grants, written only at creation to ONE owning team (`authorizeCreate`
`router.ts:2985-3030`). A team that owns S (editor on S) can create an incident for
S but cannot update/resolve/delete:
- an incident created by an admin (global manage -> `ownerTeamId: null`, router.ts
  ~2945-2958): no tuples -> `evaluateAccess` returns the caller's global verdict
  (false) -> 403;
- one created by a second team that also manages S (the creator's single team owns
  it);
- one created by an automation/service (service callers write no owner).
Contracts: `incident rpc-contract.ts:283-425`, `maintenance 307-442`, `slo 179-208`.
Handler-level add on update (`findUnattachableSystems`, `incident router.ts:~478`)
checks newly ATTACHED systems only.

G2. Health checks: a system manager can `createAndAssign`
(`healthcheck rpc-contract.ts:705-722`, parentScope manage), but the created config
carries NO ownership (docstring says so, ~695-703) and `updateConfiguration` /
`deleteConfiguration` / `pause` / `resume` are `idParam: id` on `healthcheck.healthcheck`
(`382-450`). Net: a team-scoped system manager (no global `healthcheck.healthcheck.manage`)
can create a check for S via the first-check wizard (`FirstCheckWizard.tsx:97,150`) and
then cannot edit or delete it. `createConfiguration` instead requires a `creator`
grant on `healthcheck.healthcheck` (OWN create mode). Unsure whether any UI path hides
this from the user; I did not run it.

G3. Anomaly reads are not system-scoped. `getAnomalies` / `getAnomalyBaselines` use
`idParam: "systemId"`, but the rule's resource type is `anomaly.anomaly_feed`, for which
no grants are ever written (comment `anomaly rpc-contract.ts:205-208, 347`), so the check
degrades to "global rule". `listAnomaliesPage` and `getAnomalyCounts` are `global: true`.
The backend service has no catalog/readability filter (`anomaly-backend/src/service.ts`,
`router.ts:40-62`; grep for readable/catalog found nothing in service.ts/router.ts).
Likely effects: (a) anomalies of a TEAM-PRIVATE system are visible to every holder of the
default `anomaly.anomaly_feed.read`; (b) a team-only user without that global rule is
denied the anomalies of their own system. (a) is a probable leak, flag for verification.

G4. Anomaly suppression: `suppressAnomaly` / `unsuppressAnomaly` are `idParam: systemId` on
the non-scoped type = global `anomaly_feed.manage` only (`anomaly rpc-contract.ts:451,475`).
Team that owns S cannot suppress S's anomalies. Frontend gate matches
(`SystemAnomalyWidget.tsx:257` `useAccess(anomalyAccess.feed.manage)`).

G5. Streams (log/metric/trace), automations, status pages: independent grant universes.
A stream linked to S is not visible to S's team. Streams default to NOT globally readable
(`logstream access.ts:25-27` "opt-in per team grant or global rule"; same for
automations, `automation access.ts`). So for the very resources that are private by
default, system ownership gives nothing.

G6. Privacy does not propagate down. Making a system "Private to teams" hides it, its
contacts/links, and every DERIVED read (`getIncidentsForSystem`, SLOs for system,
health status), but NOT:
- `listIncidents` / `getIncident` / `listMaintenances` (OWN grants only; an incident for a
  private system created by an admin has no marker and is visible to any global
  `incident.read` holder; `incident router.ts:255-300`, `reference-access.ts:28-70`);
- `getObjective`, `getDowntimeEvents`, `getDailySnapshots` (OWN);
- anomalies (G3).
Docs state this as deliberate ("no global join from a child back to every ancestor's
privacy flag", `docs/.../developer-guide/backend/teams.md:895-910`), but it contradicts
the user-facing note in `teams-and-access.md` ("sub-records ... are gated by the system's
access, so making the system team-only also hides them") for the types above. Mark as
doc/behaviour mismatch.

G7. Assigned-vs-owned health checks. A health check config is shared across systems
(many-to-many). A "system owns its checks" rule needs a decision for shared configs. The
codebase already has a pragmatic hybrid (`getConfiguration`, `getConfigurationAssignments`,
`getDetailedHistory` accept "OWN grant OR can read/manage an assigned system"
via handler code `assignment-access.ts`, `history-access.ts`); it is not extended to
edit/delete.

---------------------------------------------------------------------------

## 3. Walkthroughs: user with NO global rules, member of team T, T owns system S

Assumptions: T holds `owner`/`editor` on `catalog.system/S`; S public (not private) unless
stated; no `creator` grants for T unless stated. "No global rules" is the strict case. In
practice the `users` role carries the `isDefault` read rules (22 `isDefault: true` in
`*/access.ts`), so a plain user normally HAS global read on systems, incidents, SLOs,
anomalies, dependencies, dashboards, `healthcheck.status`, triage. The strict case matters
for custom minimal roles, for team-private objects, and for the non-default rules
(health-check config read, streams, automations, telemetry) which are NEVER default.

| Question | Answer | Blocking check / evidence |
|---|---|---|
| Systems list shows S | YES (data) / PARTIAL (nav) | `listSystems` `listKey: systems` (`catalog rpc-contract.ts:170-182`) lets a team grant through. Sidebar entry has `nav.accessRule: catalogAccess.system.read` and NO `manageCapability` (`catalog-frontend/src/index.tsx:61-70`), so with no global read rule the nav entry is hidden (route itself has no route-level rule; reachable by URL). `getSystem` `idParam systemId` OK. |
| S detail page opens | YES | `getSystem` `idParam` (196); `SystemHubPage` computes `canManageSystem` via `useResourceAccess` (`SystemHubPage.tsx:126-131`). |
| Every tab/section visible | NO (silently hidden) | Each hub tab/section/card declares `readAccess: <global read rule>` and the probe uses `accessApi.useAccess(rule)`, global only: `catalog-frontend/.../HubProbes.tsx:40-58`, `SystemOverviewTab.tsx:16-27`, `SystemSettingsTab.tsx:70-80`, `useSystemHubTabs.tsx:82-95`. Declared on: incident (`incident-frontend/src/system-hub.tsx:105,125`), maintenance (84), SLO (64,88), anomaly (43), dashboards (40), health (`healthCheckAccess.status` 66,92), logs/metrics/traces (36 each), automations (`catalog-frontend/src/automation-hub/system-hub.tsx:48`). A user without that global rule never sees the tab, even if the backend (DERIVED parentScope) would serve it. |
| Health checks tab | YES if `healthcheck.status` global (default) | `getSystemHealthStatus` `parentScope` read (healthcheck `rpc-contract.ts:1228`). Config details need `getConfiguration` handler OR (OK via assigned system read). Config LIST (`getConfigurations`) needs OWN grant or global `configuration.read` (not default). |
| Incidents tab | YES via DERIVED read if rule present | `getIncidentsForSystem` parentScope (`incident rpc-contract.ts:177-185`); tab hidden w/o global `incident.read` (hub gate above). |
| SLOs tab | YES-ish | `getObjectivesForSystem` DERIVED (96); tab hidden w/o global `slo.slo.read`; opening an objective detail `getObjective` `idParam id` OWN (71): no grant on the objective + no global = 403. |
| Anomalies | NO / unsure | `getAnomalies` effectively global (`anomaly rpc-contract.ts:172`), tab gated on global `anomaly.anomaly_feed.read` (`anomaly-frontend/src/system-hub.tsx:43`). |
| Dependencies | PARTIAL | `listSystemDependencies` global-effective; UI needs global `dependency.map` (`SystemDependenciesPanel.tsx:178`, `DependsOnRailSection.tsx:40`, `dependency-frontend/src/system-hub.tsx:36`). |
| Dashboards for S | YES if global dashboard.read | `listDashboardsForSystem` DERIVED (dashboards `rpc-contract.ts:56-64`); tab gated global (`dashboards-frontend/src/system-hub.tsx:40`); route `dashboards` `accessRule dashboard.read` no `manageCapability` (`dashboards-frontend/src/index.tsx:27-44`). |
| Streams linked to S | NO | OWN grants only (G5); tab gated global `logstreamAccess.read` (not default). Even WITH an own grant on a stream the tab stays hidden (HubProbes global gate) - unconfirmed in a running app, but code path is explicit. |
| Automations about S | NO | OWN (G5); tab gated global `automationAccess.read` (not default). |
| Create a health check for S | PARTIAL | `createAndAssign` DERIVED system manage works (`FirstCheckWizard`), result ownerless (G2); the full editor route `config`/`create` carries `manageCapability {healthcheck, parentType: system}` (`healthcheck-frontend/src/index.tsx:85-107`) so they reach it; `createConfiguration` needs `creator` grant (`authorizeCreate`) else 403 `RESOURCE_CREATE_FORBIDDEN`. |
| Create an incident for S | YES | `create.parent` system manage (`incident rpc-contract.ts:268-275`); `TeamOwnershipPicker` restricts to teams that manage all selected systems; route `overview` `manageCapability {incident, parentType: system}` (`incident-frontend/src/index.tsx:48-52`). Detail route `incidents.detail` has NO `manageCapability` (`:58-69`). |
| Edit an SLO on S | YES only if T owns THAT SLO | `updateObjective` `idParam: id` OWN (`slo rpc-contract.ts:187-188`). Created by T: yes. Created by admin/other team/GitOps: no (G1). SLO routes have no `manageCapability` (`slo-frontend/src/index.tsx:34,46`): needs global `slo.slo.read` (default) to open the page. |
| See S in triage/Home | YES if `triage.issues` global (default) | `getIssues` is a global rule; rows restricted to readable systems; "My teams" scope = systems T owns/edits (`triage-scope.ts:62-82`). Without `triage.issues`, 403 and `HomeTriagePage.tsx:120` gates on it. |
| Notifications about S | YES for subscribe, once they can READ S | subscription handler refuses groups of unreadable resources; delivery re-checks read (`notification rpc-contract.ts:195-208`). No team-level routing. |
| AI assistant / MCP about S | NO (tools not offered) | `isToolAllowed` / `principalSatisfiesRules` compare the tool's required rules to the principal's GLOBAL `accessRules` only (`core/ai-backend/src/resolver.ts:60-95`, enforced in `tool-executor.ts:130`; required rules from `projection.ts:279-282`). A team-only manager is never offered `incident.create`, `slo.updateObjective`, etc., while the UI offers them. Parity gap with `.claude/rules/ai-parity.md` ("same permissions"). Tools that DO appear then run through the user-scoped RPC client, so the middleware makes the final decision. |
| Search S in the palette | YES | `registerSearchProvider` -> `filterAccessibleIds` uses `listAccessibleObjectIds` (team-aware, private-aware) (`catalog-backend/src/index.ts:776-790`, `command-backend/src/search-access.ts`, `router.ts:187-200`). Commands with `manageCapability` also probed (`command-backend router.ts:81-170`). |

### Reverse: does a team grant leak anything?

- A team grant does NOT restrict others (only the private marker does). The "leaks" are
  of the other kind: private system S, but children not hiding with it (G6, G3). Worth
  verifying with a test: create private system, admin creates incident, log in as a
  plain `users` role member of no team, open `/incidents`.
- Viewer-only team: `evaluateAccess` correctly lets viewer read but not manage.
- `typeScoped` utility endpoints admit ANY grant holder of the type, including a team with
  only `creator` (`hasAnyTypeGrant includeCreator` `relation-tuple-store.ts:258-300`);
  intended.
- A `viewer` grant does not reveal management routes (see 4.1) so there is no leak there.
- A team grant on an incident/SLO while system is private: team member sees the incident
  by id even if not allowed on the system. Unlikely to matter; consistent with "OWN" model.

---------------------------------------------------------------------------

## 4. Frontend gates that only consider global rules

### 4.1 Route level
- `myManageableTypes` returns only `creator|editor|owner` relations
  (`relation-tuple-store.ts:308-325`). So `manageCapability` on a READ route (streams,
  telemetry, incidents overview, maintenance overview, health config page) does NOT
  reveal the page to a team holding only a `viewer` grant. Example: a team with Read-only
  on a (default-private-to-grant) log stream, no global `logstream.stream.read`: the
  `logs` route has `accessRule: logstreamAccess.read` + `manageCapability {stream}` (see
  `logstream-frontend/src/index.tsx:102-127` whose comment says "a team read grant must
  reveal the route") but `useRouteAccess` (`AuthAccessApi.ts:121-170`) only consults
  `myManageableTypes` -> `AccessDenied` (`core/frontend/src/App.tsx:270-300`).
  This is the clearest source of "permission denied for something they may see".
- Routes with a global `accessRule` and NO `manageCapability`, so team grants alone
  never open them:
  - SLO overview + detail (`slo-frontend/src/index.tsx:34,46`)
  - Incident detail, maintenance detail (`incident-frontend/src/index.tsx:69`,
    `maintenance-frontend/src/index.tsx:64`)
  - Dashboards list/explore/view (`dashboards-frontend/src/index.tsx:27,38,44`)
  - Dependency map (`dependency-frontend/src/index.tsx:35`, global `dependency.map` only)
  - Automations all-runs, runs, runDetail (`automation-frontend/src/index.tsx:74,110,118`)
  - Status pages list (`status-page-frontend/src/index.tsx:37`; builder has it)
  - Catalog Systems, Groups, Environments landing nav (`catalog-frontend/src/index.tsx:61-86`,
    nav `accessRule` only)
  - Triage Home (`triage-frontend/src/index.tsx:61`, global `triage.issues`)
  - Anomalies (no route; widgets)
  For default-read types this is invisible; it bites custom roles and non-default types.
- Backend `parentScope` and `listKey` endpoints behind them DO accept grants, so the
  frontend is the narrower gate.

### 4.2 Component level (`useAccess(globalRule)` on management or read surfaces)
- System hub: all tabs, sections, cards (see section 3). Files:
  `HubProbes.tsx:40-58`, `SystemOverviewTab.tsx:16-27`, `SystemSettingsTab.tsx:70-80`.
- `SystemAnomalyWidget.tsx:257`: suppress controls on global `anomaly.feed.manage` only.
- `AssignmentPanels.tsx:55` (health check defaults), `HealthCheckDrawer.tsx:208`
  (satellites), `SystemChecksOverviewCard.tsx:68` (maintenance read) - secondary rules
  that block detail for team-only users.
- `dependency-frontend` x3 on `dependencyAccess.map`.
- `HomePage.tsx:99-102`, `DashboardsListPage.tsx:15`, `DashboardPage.tsx:91`: global
  dashboard read.
- Create/edit dialogs correctly use `allowGlobal` + `TeamOwnershipPicker` (SystemEditor
  `:101`, IncidentEditor `:103`, SloEditor `:79`, CreateStreamDialog x3, etc.): fine.
- Backend gate drift signal: `logGatingDrift` (rpc.ts ~1495) only logs in dev/e2e.
- CI guards that exist (`check:manage-capabilities`) only cover route/nav `manage`
  capabilities, not hub-tab `readAccess` or procedure-level pages (the rlac.md says
  exactly that).

### 4.3 Non-frontend gates
- AI/MCP tool gate: global rules only (section 3, `resolver.ts:60-95`).
- Settings/command providers use `manageCapability` correctly (`command-backend`,
  `core/common/src/settings.ts:204`).

---------------------------------------------------------------------------

## 5. Team management UX

Where things live:
1. `Settings > Organization > Teams and access > Teams` (`/settings/access/teams`):
   create team (admin), members, managers (managers only manage membership),
   "creation rights" (admin toggles per resource type), per-team grants by name
   (admin adds; manager reads).
2. On each resource: "Who can change this" editor (TeamAccessEditor) and read-only
   "Managed by" / "Owned by" / "Private to" badges (`ResourceManagedBy.tsx`,
   `ResourceOwnerBadge.tsx`).
3. On create forms: "Owning team" picker.
4. List pages: bulk "Scope to team".
5. Roles live on a SEPARATE tab of the same page (Users / Roles / Applications).

Confusing / inconsistent:
- Four stored relations (viewer, editor, owner, creator) vs UI words: Manage / Read /
  Read-only / "Allowed to create" / "creation rights" / "Owned by". `owner` and `editor`
  look identical in the UI; owner is only a rename/delete notion in a tooltip
  (`ResourceOwnerBadge.tsx:29-30`: "Owned by X - only this team can rename or delete it")
  yet the engine treats owner = editor.
- Same concept, many labels: "Who can change this", "Team access", "Ownership and
  access", "Scope to team", "Owning team", "Managed by", "Private to teams", "Teams and
  access". Doc `teams-and-access.md` itself uses "team-only" and "private" interchangeably.
- The model "team grant = who can CHANGE; read is global unless Private" is non-obvious,
  and "Private" means different things per type (a private stream hides the stream; a
  private system does not hide its incidents, G6).
- A team does not have a profile of "what it owns": there is no "this team's systems and
  everything attached" view; per-team grants are a flat list per resource type
  (`TeamResourceGrantsEditor`).
- Managers vs members: a manager who is not a member has no resource access (grants key
  on membership). Not visible in the UI.
- Grants are granted per resource, per type: onboarding a team to a system means up to
  ~10 separate grant operations (system, each health check, each SLO, streams,
  dashboards, automation, status page...). The bulk "Scope to team" helps per type only.
- "Allowed to create" is a per-type admin switch separate from resource grants; the
  doc says incidents/maintenances don't need it (parent gate) but health checks, streams,
  automations, status pages, systems do. Note in `TeamCreateGrantsEditor.tsx:99-104`.
- Team creation is admin-only; team managers cannot create sub-teams or grant creation
  rights. `searchResources` (the by-name grant picker on the Teams page) is admin-only
  so a manager cannot use it (`rpc-contract.ts:510-518`).
- Self-lockout protection exists (`selfLockout.ts`, confirmation dialog) - good.
- Docs call out known deferrals (`teams-and-access.md` "Deferred for later"): health
  check "who can change this" visible only to existing managers; SLO labels.

---------------------------------------------------------------------------

## 6. Ranked gaps and design problems

Severity = how likely a team member hits it x how confusing.

1. **System ownership does not cascade to what is attached** (G1, G2, G5, G7). Create-time
   gating is derived (incident/maintenance/SLO/dashboard/health `createAndAssign` work for
   a system manager) but the object is then owned by ONE team and nobody else, not even the
   system's owning team, can manage it. Second team, admin-created, service-created and
   GitOps-created objects are unmanageable for the system team. Evidence: `rpc-contract.ts`
   of incident (283-425), maintenance (307-442), slo (179-208), healthcheck (382-450),
   dashboards (140-161), plus `authorizeCreate`.
2. **Frontend global gates hide what the backend would serve** (section 4). System hub
   tabs/cards/sections gate on global read rules (`HubProbes.tsx:40-58`), routes without
   `manageCapability`, and `manageCapability` blind to viewer grants
   (`relation-tuple-store.ts:308-325`). Result: a team member is shown nothing or
   "access denied" for read access they legitimately hold.
3. **Non-default resources (streams, automations, health check configs, telemetry) are in
   their own grant silos** (G5): ownership of S gives zero access to S's linked
   streams/automations. These are exactly the types that are private by default, so the
   "system team" always needs extra per-resource grants. High onboarding cost.
4. **AI/MCP parity gap**: tool visibility ignores team grants (`resolver.ts:60-95`). A
   team-scoped manager cannot drive the assistant, which violates `ai-parity.md`.
5. **Anomalies are not scoped** (G3/G4): probable leak for private systems, no team
   management of suppression.
6. **Privacy does not propagate from a private system to incident/maintenance/SLO detail
   and lists** (G6); user docs promise otherwise.
7. **Team model confusion** (section 5): 4 relations vs 2-3 UI words, 8 labels, owner vs
   editor meaningless in UI, manager vs member, admin-only team creation and creation
   rights, no "team home" showing what a team owns.
8. **Single-team ownership on create** (`OWNER_TEAM_REQUIRED`, `authorizeCreate`): forces
   the creator to pick one of their teams for every incident/maintenance, which then
   permanently excludes the other team(s) that also manage the system.
9. **Gaps in CI guards**: `check:manage-capabilities` and the conformance test do not cover
   hub `readAccess`, `typeScoped`/`global:true` mis-picks, `idParam` on a type with no
   grants (anomaly/dependency pattern - the boot validator accepts it because the rule's
   type is "scopable" only when something else scopes it), or viewer-vs-manage reveal.
10. **Ownerless-after-create window**: owner tuple written after the handler commits;
    failure leaves an unmanageable row (`rpc.ts:~820-850` comment).

---------------------------------------------------------------------------

## 7. Opinion: "system as the unit of team access, attached resources inherit"

### Does it fit the code? Largely yes, because most of the machinery already exists.

Already system-centric today:
- Reads of system-attached data are mostly `parentScope: catalog.system`
  (health status, incidents-for-system, maintenance-for-system, SLOs-for-system,
  dashboards-for-system, dependencies write, anomaly assignment config, triage acknowledge).
- Creation of incident/maintenance/SLO/dashboard/health-check-assignment is gated on MANAGE
  of the system (`create.parent`, `parentScope manage`).
- Health run history and assignments already use "OWN grant OR system access" handlers.
- Triage has a "My teams" scope = systems T owns/edits.
- `TeamOwnershipPicker` already restricts to teams that manage the selected systems.
- The ReBAC store and `evaluateAccess` are already generic and can express inheritance as a
  rule.

What does NOT fit, and what would need to change:
1. **Make the parent relation explicit as data, not a per-procedure convention.** Today
   "child X belongs to system(s) Y" is encoded ad hoc in each contract (`parentScope`
   here, `idParam` there, handler code elsewhere). Introduce a contract-level declaration
   on the child access pair (e.g. `inheritsFrom: { parent: catalog.system, via: "systemId" | "systemIds" }`)
   and have `evaluateAccess` (or a resolver layer in `auth.check`) union "grant on the
   object OR grant on any parent system of the object". Per-procedure `parentScope`/`idParam`
   modes could then collapse to one `scopedBy: system` mode for children.
2. **Children are many-to-many** (an incident spans N systems; a health check is assigned to
   N systems). Need a rule: access if ANY parent grants it for reads; for writes require
   MANAGE on at least one (or all, to match the create-parent check "ALL parents"
   `rpc.ts:660-690`). The existing `create.parent` uses ALL; edits should match that to
   avoid privilege escalation by attaching.
3. **A parent lookup the auth service can do.** `auth-backend` must not import domain
   packages (`.claude/rules/dependencies.md`). So the parent link has to be supplied by the
   owning plugin: either an extension point (`resourceParentResolver`, analogous to
   `resourceResolverRegistry` in `core/backend-api/src/resource-resolver.ts`) returning
   parent ids for child ids, or materialising parent edges in `relation_tuple`
   (`(incident:I, parent, system:S)` written on create/attach/detach). Materialised edges
   fit ReBAC and make `listAccessibleObjectIds` a single set query, but need backfill
   migrations and consistency on attach/detach (and per `optimization.md`, no pod-local
   caches).
4. **Extend to the non-system children**: streams, automations, status pages, telemetry
   sources need a system relation to inherit through. Streams already have explicit system
   links (`setSystemLinks`); automations and status pages reference systems in config.
   Inherit through those links, with the rule that a team gets READ/MANAGE on a stream only
   when it manages EVERY (or any?) linked system - a product decision (a shared stream
   linked to S1 and S2).
5. **Frontend**: replace global-only `useAccess` in hub probes and routes by capability
   derived from the contract (the machinery `useProcedureAccess` / `useSurfaceAccess`
   exists), fix `myManageableTypes` to include `viewer` for read gates, add `manageCapability`
   to read routes, and make `readAccess` on hub extensions a procedure/surface rather than a
   rule. Also make AI tool gating team-aware (resolve a tool's gate from `meta.instanceAccess`
   like `resolveProcedureGate` does in the frontend).
6. **Privacy semantics**: define "private system" to mean "everything attached is private to
   the owning team(s)". With a single inheritance mechanism, the privacy marker would be
   consulted on the parent too, fixing G6/G3 in one place.
7. **Keep an escape hatch for non-system things**: dashboards without a system, shared
   health-check templates, secrets, integrations, global automations. Those stay on direct
   grants. So the model is "system-first with direct grants as the fallback", not
   "system only".
8. **Team UX**: the Teams page should lead with "systems this team owns" (one list), with
   attached resources shown as inherited (read-only, "via system X") and an advanced section
   for direct grants. Collapse relation vocabulary to two or three UI roles (e.g. Viewer /
   Operator / Owner) with consistent words everywhere, drop `creator` from the vocabulary
   by treating "may create systems" as one team capability, and let team managers grant
   systems they manage to other teams (already allowed via `canEditObjectAccess`) from the
   Teams page (`searchResources` is admin-only today).

Risks and unknowns:
- Many-to-many semantics and API contract compatibility: a behavior change in a frozen
  contract version is not a shape change, but access broadening needs a changeset and an
  explicit note; `api-snapshots` track shape only (see `api-stability.md`).
- Migration: existing per-object grants must remain valid (union semantics keeps them).
  Materialised parent edges need a backfill and handling when a child's `systemIds` change
  (incident `updateIncident` already diffs previous/next systems,
  `incident router.ts:~478-500`).
- Performance: `listAccessibleObjectIds` is hot (every list post-filter). A parent join must
  stay one set-based query and be covered by the shared cache (see `optimization.md`,
  `state-and-scale.md`); must be correct on every pod.
- I did not verify behavior in a running instance; findings are from code reading. The
  highest-value things to confirm with a test: G2 (edit a `createAndAssign` config as a
  team-only manager), G3/G6 (private system leak via anomalies/incidents), and the viewer
  grant -> route AccessDenied case in 4.1.

Suggested sequencing if this becomes a plan (not a decision):
1. Quick wins that are independent of the redesign: viewer reveal in `myManageableTypes`
   (or a distinct read-capability probe); hub `readAccess` + routes capability-aware;
   AI tool gating team-aware; fix `anomaly` scoping (parentScope on system for reads and
   suppression).
2. One inheritance mechanism in auth (`inheritsFrom` + resolver), applied to incident,
   maintenance, SLO, dashboards, health-check assignment edits.
3. Stream/automation/status-page linkage to systems.
4. Teams page "owned systems" view and vocabulary cleanup.
