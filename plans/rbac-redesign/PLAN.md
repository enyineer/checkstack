# Access redesign for 1.0: plan

Status: draft, waiting on the open questions at the end. Evidence lives in
`discovery-rbac.md` (rules, read chains, workarounds, drift), `discovery-teams.md`
(teams and per-resource access) and `research-practice.md` (how comparable
products do it). Section numbers below (D1, W5, G1 ...) point into those files.

## Goals

Access must be easy, discoverable, understandable and correct:

- An admin picks a goal ("let guests see degraded systems", "on-call can
  acknowledge and run incidents", "team Payments runs its systems") and gets a
  correct, complete grant without knowing rule ids or cross-plugin chains.
- A team that owns a system can see and work everything attached to it.
- Every allow and deny can be explained ("why can / can't Ana do this?").
- The UI never shows a page the backend refuses, and never hides one it allows.

## What is wrong today (short)

1. **Rules don't say what they need.** Seeing degraded systems with causes takes
   about 8 rules in 8 plugins; nothing declares that, and a missing rule fails
   silently (swallowed 403s, hidden badges, raw "dependency" in "not checked").
2. **Two levels are not enough.** 17 workarounds: verbs hidden in resource names
   (`roles.create.manage`, `acknowledgement.manage`), a second read rule per noun
   that manage does not imply, manage doubling as "run / pause" and "see sensitive
   detail", a default-granted acknowledge rule that only works with system manage.
3. **"Manage implies read" exists only in the frontend.** The backend matches rule
   ids exactly, and there are five or more different copies of the check.
4. **System ownership does not cascade.** A team that owns a system can create an
   incident, SLO or health check for it and then cannot edit it; streams,
   automations and status pages ignore system ownership entirely.
5. **Correctness leaks.** The system page shows health, incident, maintenance and
   SLO data with only `catalog.system.read`, unlike the feature endpoints;
   anomalies (and probably incident/maintenance/SLO detail) ignore a team-only
   system.
6. **The frontend and AI ignore team grants** in many places (hub tabs, routes,
   `myManageableTypes` without viewer, AI tool visibility).
7. **The Roles UI is a flat list of 101 raw ids**, no presets, no dependencies, no
   explanation, no AI parity.

## The model

Contract shapes do not change (snapshots record no access data), so this can land
in 1.0 without a new contract version.

### 1. Capabilities: what admins grant

A plugin declares capabilities in its `*-common` package, one definition for UI,
backend and AI:

```ts
export const incidentCapabilities = defineCapabilities(pluginMetadata, {
  view: {
    title: "View incidents",
    description: "See incidents, their updates and history.",
    level: "view",
    rules: [incidentAccess.incident.read],
    requires: [catalogCapabilities.viewSystems],
    publicSafe: true,
  },
  respond: {
    title: "Respond to incidents",
    description: "Declare incidents, post updates and resolve them.",
    level: "operate",
    rules: [incidentAccess.incident.respond],
    requires: ["view"],
    scopedBy: "system",
  },
  manage: {
    title: "Manage incidents",
    description: "Edit and delete any incident, change incident settings.",
    level: "admin",
    rules: [incidentAccess.incident.manage],
    requires: ["respond"],
  },
});
```

- **One shared level ladder**: `view < operate < edit < admin`. `operate` covers
  acting on existing things without changing configuration (acknowledge, run now,
  pause, post an update, mute). `edit` creates and changes configuration. `admin`
  deletes, publishes, grants, changes settings. Plugins name capabilities in their
  own words, but every capability sits on one level.
- **`requires` is data.** Granting a capability includes what it requires,
  transitively, across plugins (domain may require domain or platform, never the
  reverse: same direction rule as packages). This is what answers "which rules does
  X need".
- **`publicSafe`** marks the only capabilities the Anonymous role may hold.
- **Rules stay** as the enforcement detail: procedures keep `access: [rule]`. Rules
  gain the levels they need (`respond`, `operate`, ...) so a verb no longer hides in
  a resource name. Every rule belongs to exactly one capability (CI check).
- **Roles store capabilities**, not rules. A capability that gains a rule in a later
  release reaches every role holding it (the stale-custom-role problem other products
  have). A role may still hold extra raw rules ("advanced"), so migration is exact.
- **Implication is real in the backend**: one shared `hasRule` function used by the
  RPC middleware, hub, search, palette, triage and the frontend, with "a higher level
  of the same noun implies the lower" built in.

### 2. Built-in roles (presets)

| Role | What it is |
|---|---|
| Viewer | every `view` capability |
| Responder | Viewer + every `operate` capability (acknowledge, respond to incidents, run and pause checks, mute anomalies) |
| Editor | Responder + every `edit` capability (build checks, SLOs, dashboards, automations) |
| Admin | everything (today's admin, `*`) |
| Anonymous | empty by default; can hold only `publicSafe` capabilities |

Plugins add their capabilities to presets by level, so a new plugin's "view"
appears in Viewer without editing core. Custom roles start from a preset and add or
remove capabilities; the editor shows the difference from the preset.

### 3. Teams own systems; attached things inherit

- A team holds a **team role on a system**: Viewer, Responder, Editor or Owner
  (Owner = Editor + may share the system with other teams). Today's
  viewer/editor/owner tuples map one to one; "Responder" is new.
- Everything attached to a system **inherits** the team's role on it: health checks
  assigned to it, incidents and maintenances for it, SLOs, anomalies, dependencies
  from it, system dashboards, streams and automations linked to it, status-page
  widgets about it. The owning plugin declares the edge
  (`scopedBy: { type: catalog.system, via: "systemIds" }`) and supplies the parent
  lookup through an extension point, so `auth-backend` stays free of domain imports.
- Direct grants on a single object stay as the fallback (dashboards without a
  system, shared check templates, secrets, integrations).
- **Private systems are private all the way down**: incidents, SLOs, anomalies and
  the rest of a private system are visible only to its teams (fixes G3/G6).
- "May create" stays a per-team capability (today's `creator`), shown in the same
  place.

### 4. Guests

The Anonymous role is empty. In its editor the admin sees goal presets made of
`publicSafe` capabilities, for example **Status overview**: systems, health status,
incidents, maintenances, dependencies (cause chains), SLO status, anomalies.
Private systems never show to guests. The guest Home shows the current issues
when the role allows it (today triage is signed-in only). A **"Preview as guest"**
button renders Home and Systems with only the Anonymous role.

### 5. Explain and check

- **Access checker**: pick a user, a role, a team or "Guest", and a page, system or
  object. Shows allowed or denied per capability, with the source ("role Responder",
  "team Payments, Owner of Checkout") and, when denied, the smallest grant that would
  allow it.
- **Missing-access states** replace silent hiding: "Not checked: dependencies (needs
  View dependencies)" instead of raw ids; badges and tabs say what's missing to
  admins.
- **Diff before save** on roles and team grants: "12 users gain Respond to
  incidents".
- **AI parity**: `auth.getCapabilities` (discovery), `auth.explainAccess`
  (checker), `auth.proposeRole` with a dry-run diff, guidance on designing roles.

### 6. UI

- **Settings > Roles**: preset cards, then capabilities grouped by feature, one row
  per feature with the four levels as columns, required capabilities ticked and
  locked with "included because ...", search by task.
- **Settings > Teams**: a team page leads with "Systems this team owns", their
  inherited things listed read-only ("via Checkout"), then members, then direct
  grants (advanced). Team managers can share systems they own with other teams.
- **User page**: effective access summary and the checker.

## Correctness fixes (independent of the model, done first)

1. System hub contributors check the feature capability, not only system read
   (finding 2).
2. Anomaly reads and counts become system-scoped; incident/maintenance/SLO detail
   honours private systems (G3, G6). Regression tests first.
3. Backend implication (one `hasRule`), and all copies replaced (D2, W16).
4. Frontend drift D1-D8: Dependencies tab gate, ungated badge and catalog queries,
   satellite read, catalog route gates, read-only pages for secrets/integrations/
   satellites, health check route gates.
5. Frontend and AI respect team grants: hub probes, routes (`manageCapability` incl.
   viewer), AI tool visibility (G4 of the teams file).
6. Triage: `getIssues` intersects with readable systems; "healthy" count excludes
   systems with hidden sources; readable "not checked" text.
7. Orphan rules removed or wired (`ai.mcp.manage`, cache/queue plugin rules, ...).

## Migration (append-only, automatic, no manual steps)

- Roles: each role's rules become the capabilities they fully cover; leftovers stay
  as raw rules. Nobody gains or loses access through migration.
- The default "Users" role becomes Viewer (same reads it has today, plus the
  view capabilities it was missing through implication; listed in the upgrade notes).
- Team tuples keep their meaning; inherited access is new and additive (listed in
  the upgrade notes and the changeset).
- Rule ids renamed for verbs (`acknowledgement.manage` -> `issue.acknowledge`, ...)
  are migrated in role rows by the same migration.

## Checks added

- Every rule belongs to exactly one capability; every capability has title,
  description, level; `requires` is acyclic and follows the dependency direction.
- Every page's queries are covered by its route's capability (a generated
  "page needs" map checked against `useQuery` calls in tests where feasible).
- Every child type with a `systemId` declares `scopedBy` or a reason.
- Behavioural matrix test: personas (guest with Status overview, Viewer, Responder,
  Editor, team Responder on one system, team Owner) x key procedures, allow/deny.

## Work packages (Sonnet subagents, in this order)

1. Correctness fixes 1-3 and 6 (backend), with tests. Parallel: frontend drift 4.
2. Capability API in `@checkstack/common` + `hasRule`; capability declarations in
   every plugin (split into 3-4 agents by plugin area); CI check.
3. Role storage, migration, presets, Anonymous `publicSafe` cap; auth contract
   additions (`getCapabilities`, `explainAccess`, `proposeRole`).
4. System inheritance: parent-lookup extension point, `evaluateAccess` union,
   private propagation, contributions from each child plugin, team Responder role.
5. UI: Roles editor, Teams page, user access summary, access checker, guest preview,
   missing-access states.
6. Docs (teams-and-access rewritten around goals, developer guide for capabilities),
   AI guidance, upgrade notes, changesets; full checks; browser verification of
   each persona.

## Decisions (maintainer, 2026-12-09)

- Scope: full redesign for 1.0 (capabilities, level ladder, presets, system inheritance, checker, new Roles/Teams UI, all correctness fixes).
- Presets Viewer/Responder/Editor/Admin replace the Users role; new users get Viewer. Presets are fixed; custom roles start from a preset and show a diff.
- Multi-system objects: reading needs any linked system. Editing operational records (incidents, maintenances, acknowledgements) needs manage on ANY linked system; configuration (checks, SLOs, streams, automations, dashboards) needs ALL linked systems.
- Guests: goal presets (e.g. Status overview) on the Anonymous role from guest-safe capabilities only, applying to all non-private systems; guest Home shows current issues; "Preview as guest".
