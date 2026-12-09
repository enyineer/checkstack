# Wave 2 brief: capability declarations (shared by all wave 2 agents)

Read `PLAN.md` (incl. "Decisions") and `WAVE-NOTES.md` first. The API exists:
`defineCapabilities` / `validateCapabilityRegistry` / `PRESET_ROLES` in
`core/common/src/capabilities.ts`, docs in
`docs/src/content/docs/developer-guide/backend/capabilities.md`, backend
registration `env.registerCapabilities([...])` in a plugin's `register()`,
`accessPair(resource, { read, operate?, manage }, { pluginId })` for three-level
rules, `isRuleGranted` for every rule check (manage > operate > read implied).

## What each plugin gets

1. `src/capabilities.ts` in the plugin's `*-common`, exported from its index as
   `<camelPluginId>Capabilities` (e.g. `incidentCapabilities`). Every access rule
   the plugin defines is claimed by exactly one capability.
2. `env.registerCapabilities(Object.values(<x>Capabilities))` in the backend's
   `register()` (small targeted Edit; another agent is adding shutdown hooks in
   the same files - re-read before editing, never rewrite whole files).
3. A test in the `*-common` package: `validateCapabilityRegistry` over the
   plugin's capabilities (plus the capabilities it `requires` from other plugins)
   returns no issues, and every rule in `access.ts` is claimed.

## Naming and wording

- Key: lowerCamel, no dots (`view`, `viewSystems`, `respond`, `acknowledge`,
  `run`, `edit`, `admin`). Id becomes `<pluginId>.<key>`.
- Title: sentence case, the words a user would search for, glossary nouns from the
  UI ("View incidents", "Respond to incidents", "Build health checks",
  "Manage status pages"). Description: one plain sentence saying what the person
  can do, no rule ids, no em-dashes.

## Levels (pick the lowest that fits)

| Level | Means | Examples |
|---|---|---|
| view | see it | view systems, view health status, view incidents |
| operate | act on existing things without changing configuration | acknowledge issues, declare/update/resolve incidents and maintenances, run now / pause / resume checks, run or cancel automations, mute or suppress anomalies, test a connection, trigger a GitOps sync |
| edit | create and change configuration | build health checks, SLOs, dashboards, automations, streams, status pages |
| admin | delete anything, settings, publishing, secrets, users, roles, grants | manage secrets, roles, platform settings |

Viewer = all view, Responder = + operate, Editor = + edit, Admin = everything.
So: a capability that only a platform admin should have is `admin`, never
`edit`. Exposing secret values, ingest tokens or access control is `admin`.

## Operate rules (new)

Where a procedure today needs `manage` only because there was no middle level,
add an `operate` rule (`accessPair` with `operate`) and switch THAT procedure's
`access` to it. `manage` holders keep access by implication. Typical: incident
and maintenance create/addUpdate/resolve/close; health check pause/resume/run
now; automation manualRun/cancelRun/testScript; anomaly suppress/unsuppress/mute;
integration testConnection; telemetry testSourceConfig; gitops triggerSync;
triage acknowledge. For an operate action on a system's data use
`parentScope: { resourceType: <system type>, action: "read", ... }` (the own
operate rule is now enforced by the middleware; a team grant on the system at
`teamActionForLevel("operate")` = manage also allows it).

Do NOT rename or delete existing rule ids in this wave, EXCEPT a rule that only
existed as a workaround and is fully replaced by a new operate rule (e.g.
`triage.acknowledgement.manage`). List every removed or replaced rule id with its
replacement in your final report under "Rule id mapping" (wave 3 migrates role
rows with it). Never remove a rule without a replacement mapping.

## requires

- Declare what a capability needs to be useful: "View incidents" requires
  "View systems" (catalog), "Respond to incidents" requires "View incidents".
- A capability may require capabilities of its own plugin, of a domain plugin, or
  of a platform plugin. A PLATFORM plugin (auth, automation, ai, integration,
  command, status-page, triage, satellite, notification, gitops, secrets,
  script-packages, telemetry, usage-reporting, navigation) must NOT require a
  domain capability (catalog, healthcheck, incident, maintenance, slo, anomaly,
  dependency, dashboards, streams): same rule as package dependencies
  (`check:dependency-direction`). Importing another plugin's `*-common` for a
  `requires` must follow that rule; run `typecheck:references:generate` if you
  add a workspace dependency.
- A requirement may not have a higher level than the capability (validator).

## publicSafe

Only read capabilities that make sense for anonymous visitors of a status-style
view: systems (and groups, environments), health status, incidents, maintenances,
dependencies, SLO status, anomalies, triage issues, published status pages,
published dashboards, wall links. Never configuration, history detail, logs,
metrics, traces, secrets, automations, AI, admin.

## scopedBy

For things attached to systems (health check assignments, incidents,
maintenances, SLOs, anomalies, dependencies, system dashboards, streams linked to
systems, automations about systems): `scopedBy: { type: "catalog.system", via:
"<input/record field, e.g. systemIds>" }`. Informational for wave 4.

## Frontend

When you switch a procedure to an operate rule, check its frontend gate: gates
derived from the procedure (`useProcedureAccess`, `useGatedMutation`,
`useGatedQuery`) follow automatically; hand-picked `useAccess(rule)` for that
action must be changed to the procedure-derived hooks.

## Verify (per agent, on your packages)

`bun run typecheck`, `bun run lint` (0 errors), `bun run test <your package
paths>` (path filters work now), `bun run check:capabilities`,
`bun run check:api-stability` (contracts' `access` metadata is not in snapshots;
run `generate:api-snapshots` only if it says a snapshot is stale),
`bun run check:ai-exposure`, `check:dependency-direction`,
`check:manage-capabilities`, and the conformance test
`core/backend/src/plugin-manager/instance-access-contract-conformance.test.ts`.
Patch/minor changesets per package. Don't run `generate:docs-index`.

## Report

Capabilities per plugin (id, level, rules, requires, publicSafe), new operate
rules and the procedures switched, "Rule id mapping", behaviour changes for
existing users, anything not done.
