---
title: "Frontend access gating"
description: "Gate create buttons, management pages, and per-row actions so team-scoped users see exactly what the backend authorizes."
---

Checkstack authorizes actions with two layers: global RBAC access rules
(role grants) and resource-level ReBAC grants (a team may manage a specific
system, or create a whole type). The backend enforces both. Your frontend must
gate its buttons on both too, or a team-scoped user either sees an action the
backend will reject, or - worse - never sees an action the backend would have
allowed.

The backend contract already declares, per procedure, BOTH the access rule
(`access`) AND how it is instance-scoped (`instanceAccess`). So the correct
frontend gate is a pure function of the procedure you are about to call - you do
NOT hand-pick a check and restate the object type. **Derive the gate from the
procedure.** The `accessApi` (from `@checkstack/frontend-api`, resolved with
`useApi(accessApiRef)`) plus the gate-fused client hooks give you this.

| What you gate | Use |
| --- | --- |
| A route and its sidebar entry | `gate: { procedure }` on the route |
| A page | `useSurfaceAccess` with the procedure that lists the page's data, for `PageLayout`'s `allowed` |
| A read | `client.proc.useGatedQuery(input)` |
| A create, save or delete button | `client.proc.useGatedMutation({ gateInput })` |
| Buttons in the rows of a list | `useResourceAccess({ accessRule, objectType, resourceIds })` |
| A picker of resources | `ScopedResourcePicker` |

## The `Gate`: one value for every visibility decision

Routes, sidebar entries, settings pages and sections and the command palette all answer "may this caller see it?" with ONE serializable value, a `Gate` from `@checkstack/common`. A gate is data, so the shell, the palette, the command backend and AI tools evaluate the same thing with `evaluateGate` without running plugin code.

```ts
type Gate =
  | { procedure: ProcedureWithMeta } // derived from a contract procedure (preferred)
  | { signedIn: true }               // any signed-in caller
  | { anyRule: readonly AccessRule[] } // holds at least one global rule
  | { managesAnyTeam: true }         // manages at least one team
  | { inAnyTeam: true }              // member or manager of a team
  | { public: true }                 // everyone, signed in or not
  | { all: readonly Gate[] }         // AND
  | { any: readonly Gate[] };        // OR
```

`{ procedure }` reads the contract: the caller passes when the procedure's `userType` admits them AND they hold its access rule, or, for a team-scoped procedure, their team holds a role on at least one object of the type that is strong enough for the rule's level: a Viewer passes a `read` gate, a Responder an `operate` gate, an Editor or Owner a `manage` gate. A `create` procedure also passes for a team that may create the type, that has such a role on the parent it creates for, or that may create a declared sibling type. This is the same decision the backend makes when the procedure is called. A procedure with no rule admits every caller its `userType` admits.

```ts
import { PUBLIC_GATE, SIGNED_IN_GATE, evaluateGate } from "@checkstack/common";

// A page that calls listAutomations: global read OR any team role on an automation.
const gate = { procedure: AutomationApi.contract.listAutomations };

// Either of two surfaces, or a plain rule.
const either = {
  any: [
    { procedure: incidentContract.getIncident },
    { procedure: incidentContract.getBulkIncidentsForSystems },
  ],
};
```

Rules of thumb:

- A route or section that calls a procedure of a team-scopable type gates on that procedure, never on the bare rule, or team-scoped users never see it.
- A gate has no negation, so a gate satisfied by the facts loaded so far is final even while the rest is loading.
- A guest (the Anonymous role holding a rule) does not pass a `{ procedure }` gate whose `userType` is `authenticated`: the backend would reject the call. Add `{ anyRule }` inside an `any` when a rule-holding guest must pass.
- A bare manage rule of a team-scopable resource with no procedure gate is a mistake: `bun run doctor` reports it in your plugin, and `bun run check:manage-capabilities` in this repository.

In React, evaluate a gate with the access API:

```tsx
const accessApi = useApi(accessApiRef);
const { allowed, loading } = accessApi.useGateAccess({ signedIn: true });

// The facts themselves, for code that evaluates many gates at once.
const { principal } = accessApi.useGatePrincipal();
const visible = entries.filter((entry) => evaluateGate({ gate: entry.gate, principal }));
```

`useGateAccess` shares one principal query (rules plus manageable types), so calling it with different gates costs no extra requests.

## Prefer gate-fused hooks: the gate IS the call

The strongest pattern welds authorization to the call, so the two can never
drift. The plugin client's mutation/query hooks have gate-fused variants that
derive the verdict from the SAME procedure and input the call uses, and return it
as `{ allowed, accessLoading }` on the result. You cannot get `mutate` without
the verdict.

```tsx
const client = usePluginClient(AutomationApi);

// The control reads its own enablement from the same object it calls `mutate` on.
// `gateInput` carries the id the gate needs (the same id `mutate` will send);
// omit it for create/global gates.
const update = client.updateAutomation.useGatedMutation({
  gateInput: { id: automationId },
  onSuccess: () => toast.success("Saved"),
});

{update.allowed && (
  <Button onClick={() => update.mutate(fullInput)}>Save</Button>
)}
```

## Reads: `useGatedQuery`

A plugin client has no plain `useQuery`: `client.proc.useGatedQuery(input?,
options?)` is the only read. It derives the gate from the procedure's contract
(its `userType`, including signed-in-only, its access rule and its
`instanceAccess` mode, with per-instance ids read from the SAME `input`), never
fires a call the caller is not allowed to make (no guaranteed-403 fetch, also not
through `refetch()`), and returns a `GatedRead<T>`:

```tsx
const client = usePluginClient(AnomalyApi);
const anomalies = client.getAnomalies.useGatedQuery({ state: "anomaly" });

switch (anomalies.state) {
  case "denied": {
    return null; // the caller may not read it: the section does not show up
  }
  case "loading": {
    return <Skeleton className="h-24 w-full" />;
  }
  case "idle": {
    return null; // `enabled: false` and no data yet
  }
  case "error": {
    return (
      <QueryErrorState
        error={anomalies.error}
        resource="anomalies"
        onRetry={() => void anomalies.refetch()}
      />
    );
  }
  case "ready": {
    return <AnomalyList anomalies={anomalies.data} scope={anomalies.scope} />;
  }
}
```

`data` exists only in the `ready` state; reading it earlier does not compile.
Most components hand the read to `QueryBoundary` instead of switching by hand
(see [Query error vs empty](/checkstack/developer-guide/frontend/list-states/#query-error-vs-empty)).
Every read carries `allowed` and `accessLoading` too, so a component can also
branch on the verdict alone.

The verdict comes from `useProcedureAccess` (below) with the same procedure and
input. A ready read also carries its `scope`: `visible` when the procedure's
result is filtered to the caller (a `listFilter`, `record` or `parentRecord`
read without the global rule, or a rule-less read whose access the handler
enforces and documents with `accessNote`), else `all`. Word an empty `visible` result as
"nothing you can see".

When a read is not ONE procedure call, use the gated helpers, which take the
contract procedure the query function calls as `reads` (the client exposes it
as `client.proc.procedure`):

| Helper | For |
| --- | --- |
| `useAllPagesQuery({ pluginId, name, query: client.listX, filters })` | Every page of a `{ limit, offset }` list, as `GatedRead<{ items, total, truncated }>`. |
| `useGatedCustomQuery({ reads, gateInput?, queryKey, queryFn })` | A custom query function (a merge of pages, a client-side join). |
| `useGatedQueries({ reads, gateInput?, queries })` | A fan-out over a dynamic list; returns `GatedRead[]`, merge with `mergeReads`. |
| `useGatedInfiniteQuery({ reads, gateInput?, queryKey, queryFn, initialPageParam, getNextPageParam })` | "Load more" paging, plus `fetchNextPage` / `hasNextPage`. |

TanStack's own `useQuery` / `useQueries` / `useInfiniteQuery` are not
imported in a frontend, and `@checkstack/frontend-api` exports none of them. `useAccessFactQuery` is reserved for the access
machinery itself (the auth plugin reading the caller's own rules and team
facts, which the gate is computed from). The
[gated-query-usage guard](/checkstack/developer-guide/frontend/ui-guards/)
fails on any other use.

### A failed access check is not a refusal

While the caller's own rules or team facts cannot be loaded, a verdict stays `loading` and carries `failure: { error, retry }`. A gated read then reports `state: "error"` with that error, and its `refetch` asks for the verdict again. So a lost connection reads "could not load", never "no access".

### Denied renders nothing

A `denied` read means the caller may not call the procedure at all. Render
nothing for it: the section, card or tab must not show up. Do not render the
empty state ("No anomalies") and do not render an error. Show an explicit
no-access note only where a page already exists for that caller and should
say so (`QueryBoundary`'s `denied` prop, `MissingAccessNotice`).

### One evaluator for the app and the test personas

"May this caller call this procedure?" is answered by ONE pure evaluator in
`@checkstack/common` (`procedure-access.ts`):

1. `planProcedureAccess` reads the contract metadata, the input and the
   caller's global rules and says which team facts (if any) the verdict needs.
2. The caller loads those facts: the real access API (auth-frontend) from the
   server, the test persona API (`createPersonaAccessApi` in
   `@checkstack/test-utils-frontend`) from the persona.
3. `decideProcedureAccess` returns the verdict.

Because both run the same two functions, a test persona (`adminPersona()`,
`userPersona({ rules })`, `teamPersona(...)`, `guestPersona()`) can never
admit or refuse a caller the real app treats differently.
`scripts/procedure-access-parity.test.ts` runs every contract procedure
against every kind of caller through the evaluator: it must answer every
procedure without throwing, refuse a guest every signed-in-only procedure and
admit an admin to everything a browser calls.

## Derive a standalone gate: `useProcedureAccess`

When the gate is not one-to-one with a mutation you own (a page-level decision, a
compound `disabled`, a `useEffect` dependency), derive it directly from the
contract procedure - still no hand-picked check, no restated object type:

```tsx
const { allowed, loading } = accessApi.useProcedureAccess(
  AutomationApi.contract.updateAutomation,
  { id: automationId }, // input for a per-instance gate (`by: "id"`); omit for create/global
);
```

`useProcedureAccess` reads the procedure's declared `instanceAccess` and
dispatches to the right check automatically: `global` -> the global rule;
`id` -> a per-instance grant on the resolved id; `create` -> create
capability (incl. a role on a declared `parent`); `type` ->
global-or-any-team-grant of the type; `parent` -> the parent grant;
`record`/`bulk` -> open (the server filters); a `listFilter` call -> the own rule held globally OR any team grant of the type (the server filters the rows, but a caller with neither gets a categorical 403, so the call gate is record-scoped: `resolveCallGate`); a `parentRecord` bulk read (e.g. incidents for many systems) -> the own rule held globally OR a team grant on at least one parent object at the own rule's team action (the `recordScoped` gate, answered by `auth.myTeamGrantTypes`), so `useGatedQuery` returns `denied` (and never fires) for a caller the server would answer with FORBIDDEN, instead of rendering an error state. Because the
mode is derived, a call site can no longer gate on the wrong thing.

## Coarse surface gate: `useSurfaceAccess`

For the "can the user reach this management surface at all" decision (a page's
top-level `allowed`), derive it from a REPRESENTATIVE procedure of the page
instead of hand-passing the object type:

```tsx
// True for global-rule holders AND for a team that can create/manage-any of the
// type - derived from the contract, so it can't drift from `objectType`.
const { allowed, loading } = accessApi.useSurfaceAccess(
  AutomationApi.contract.listAutomations,
);
```

## The remaining hooks (non-procedure gates)

Some gates are genuinely not tied to a single procedure call - keep these:

- `useAccess(rule)` - a plain global RBAC check. Use it for actions that are NOT
  resource-scoped (settings pages, global toggles), and for the
  `TeamOwnershipPicker`'s `allowGlobal` flag (see below).
- `useResourceAccess({ accessRule, objectType, resourceIds, action? })` - "which
  of these specific resources may the user act on?" Use it for per-ROW controls
  (one predicate over an ARRAY of ids, which the single-input gate hooks can't
  express) and to filter resource pickers.
- `useCanAccessType({ accessRule, objectType, parentType? })` - the string-typed
  surface gate `useSurfaceAccess` wraps. Prefer `useSurfaceAccess` at call sites;
  a route's `{ procedure }` gate uses the same semantics.

All of these OR the global rule with team-derived grants, so a user holding the
global manage rule always sees everything.

- `useIsAuthenticated()` - whether someone is signed in: `{ loading,
  isAuthenticated }`.
- `useUsableAccess(procedure)` - whether the caller has anything the procedure
  could return, for a link to a page that would otherwise be empty.

For anonymous callers the team-derived path is skipped entirely: the backing
procedures (`canCreate`, `myTeamGrantTypes`, `listMyAccessibleResources`) are
authenticated-only and a guest holds no team grants, so the hooks resolve from
the global (anonymous-role) rules alone and never fire a request that could
only fail with 401 "Authentication required".

## Reference resource types by constant, never a string

`objectType` and `parentType` are typed `ResourceType` values, not raw strings.
Each `*-common` package exports plugin-qualified constants taken from the `type`
of its `defineResource(...)` declaration. A type of a plugin you do not depend on comes from
`foreignResourceType({ qualified: "catalog.system" })`:

```ts
// e.g. catalog-common/src/access.ts
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export const catalogSystemResource = defineResource({
  plugin: pluginMetadata,
  id: "system",
  label: "System",
  labelPlural: "Systems",
  levels: { read: { description: "View systems" }, manage: { description: "Manage systems" } },
});

export const catalogResourceTypes = {
  system: catalogSystemResource.type, // "catalog.system"
};
```

Import and use the constant (`catalogResourceTypes.system`,
`incidentResourceTypes.incident`, ...) at every capability call site. A raw
`"catalog.system"` string is NOT assignable to `ResourceType`, so a typo fails
typecheck. `parentType` mirrors your backend contract's
`instanceAccess.parent.type` when the type is created "for" a
parent (an incident/maintenance/SLO is created for a `catalog.system`); omit it
for top-level types.

## Gate a create button and its page

Gate a create button on the create procedure - either its fused mutation, or
`useProcedureAccess` on the create proc. Both derive the create capability
(the global rule, a team create grant, or a team role on the declared `parent`
that is strong enough for the rule's level) straight from the contract; there is no hand-passed object type
or parent type to drift.

```tsx
import { useApi, accessApiRef, usePluginClient } from "@checkstack/frontend-api";
import { IncidentApi } from "@checkstack/incident-common";

const accessApi = useApi(accessApiRef);
const client = usePluginClient(IncidentApi);

// Fused: the create mutation carries its own verdict.
const create = client.createIncident.useGatedMutation({
  onSuccess: () => toast.success("Incident opened"),
});

// The page itself is open to everyone who may list, not only to creators.
const page = accessApi.useSurfaceAccess(IncidentApi.contract.listIncidents);

return (
  <PageLayout allowed={page.allowed} loading={page.loading} createAction={
    create.allowed ? <Button onClick={openEditor}>Report incident</Button> : undefined
  }>
    {/* ... */}
  </PageLayout>
);
```

## Gate per-resource actions

On a list page, pass every visible id to `useResourceAccess` once and gate each
row's controls with the returned `canAccess(id)` predicate. Do NOT reuse the
create-capability boolean for row actions - a user who can create incidents is
not necessarily allowed to edit every existing one.

```tsx
const { canAccess } = accessApi.useResourceAccess({
  accessRule: incidentAccess.incident.manage,
  objectType: incidentResourceTypes.incident,
  resourceIds: incidents.map((i) => i.id),
});

// in each row:
{canAccess(incident.id) && (
  <Button onClick={() => edit(incident)}>Edit</Button>
)}
```

On a detail page, pass the single id:

```tsx
const { canAccess } = accessApi.useResourceAccess({
  accessRule: incidentAccess.incident.manage,
  objectType: incidentResourceTypes.incident,
  resourceIds: incident ? [incident.id] : [],
});

{canAccess(incident.id) && <Button onClick={resolve}>Resolve</Button>}
```

> [!NOTE]
> `canAccess` fails closed: it returns `false` while access is still resolving,
> so a control briefly hides rather than flashing then disappearing. Pair it with
> the returned `loading` flag if you want to defer rendering the row instead.

> [!IMPORTANT]
> These hooks gate VISIBILITY only. The backend still enforces authorization on
> every mutation via `autoAuthMiddleware`, so a hidden button is defence in
> depth, not the security boundary. Never move an access decision that the
> backend owns into the frontend.

## Gate multi-select bulk actions

A list with mass actions (mass delete, mass resolve/complete) restricts the
selectable rows to the ones the caller can MANAGE, using the SAME
`canAccess(id)` predicate as the per-row controls. Only render a row's checkbox
when `canAccess(id)` is true, and derive the select-all set from those ids so a
row the backend would reject is never selectable.

```tsx
// pure helpers keep the gating testable (put them in a `*.logic.ts` file)
const selectableIds = selectableIncidentIds({ incidents, canAccess });
// of the selection, the subset still eligible for the "resolve" action:
const resolvableSelected = resolvableIncidentIds({ selectedIds, incidents, canAccess });

// per row:
{canAccess(i.id) && (
  <Checkbox checked={selectedIds.has(i.id)} onCheckedChange={() => toggleOne(i.id)} />
)}
```

Prune the selection whenever the selectable set changes (a refetch, a revoked
grant, a deleted row) so a stale id can never be submitted, and submit only the
still-eligible subset. The backend mirrors this with the `bulk`
instance-access mode, which authorizes each id server-side and reports a per-id
result - so a mismatched frontend gate can only under-offer, never grant access.

## Gate a route and its sidebar entry

A route declares one required `gate`. The route guard, the sidebar entry and the command palette all evaluate it, so a team-scoped user sees the entry exactly when the page will open for them. Gate a route on the procedure it calls and the team access comes with it (resolved once via `auth.myTeamGrantTypes`). A page that LISTS things to edit names its update procedure next to its create procedure (`{ any: [{ procedure: createX }, { procedure: updateX }] }`): `createX` alone answers "may create a new one", which an Editor of one object may not.

```ts
// incident-frontend/src/index.tsx
{
  route: incidentRoutes.routes.overview,
  // A grant on an incident (getIncident) or on a system
  // (getBulkIncidentsForSystems) opens the page without the global read rule.
  gate: {
    any: [
      { procedure: incidentContract.getIncident },
      { procedure: incidentContract.getBulkIncidentsForSystems },
    ],
  },
  load: () => import("./pages/IncidentsPage").then((m) => ({ default: m.IncidentsPage })),
}
```

The incident plugin's single sidebar entry lives on this landing route. The page then renders the management table or the read-only overview based on `useCanAccessType` - see
[One entry per feature](/checkstack/developer-guide/frontend/routing/#one-entry-per-feature).

Gate the page's own `PageLayout allowed` on `useSurfaceAccess` (pass a
representative procedure of the page) so it agrees with the route guard without
restating the object type.

## Filter resource pickers to what the backend accepts

When a form lets the user SELECT resources to act on (an incident's affected
systems, an SLO's target system, a group's members), offer only the resources
the backend will accept. Match the filter to the backend's actual authorization:

- If the mutation requires MANAGE on every referenced resource (a
  maintenance needs manage on every system, a dependency on its target), use `ScopedResourcePicker` from `@checkstack/auth-frontend` with
  `action="manage"`. It searches `auth.pickResources`, which scopes the results
  to the caller on the server, so the page never loads every resource to filter
  it client-side. Pass `excludeIds` for what the form rules out (the edited
  object itself, resources it already links); they are dropped before paging.
- When the caller holds the global manage rule of the OWNING resource and the
  backend then accepts any system (incident and maintenance editors), pass
  `action="read"` instead.
- A status page follows the systems its widgets show, and saving it needs the
  Editor role on EVERY one of them, so its builder manage-filters the system
  pickers with `useManageableResources` (`allowAllOverride` when the caller holds
  `statuspage.page.manage`, `keepIds` for the systems the page already shows). The
  platform builder never imports the catalog: the catalog contributes the rule and
  type as `systemAccess` through `StatusPageScopeSourceSlot`.
- If the mutation is a pure READ relationship, do NOT manage-filter - that
  would wrongly hide readable resources.

```tsx
const { allowed: allowGlobal } = accessApi.useAccess(incidentAccess.incident.manage);

<ScopedResourcePicker
  id="incident-systems"
  mode="multiple"
  resourceType={catalogResourceTypes.system}
  action={allowGlobal ? "read" : "manage"}
  value={systemIds}
  onValueChange={setSystemIds}
/>;
```

A selected id the caller can no longer use stays visible (named "No longer
accessible") so editing never silently drops an existing link. To show names for
ids a page already holds (list rows, an error naming a cycle), use
`useResourceNames({ resourceType, ids })` rather than loading the whole list.

## Gate affordances, not structure

Capability gating hides ACTIONS - it must never unmount structural DOM that a
read-only user's view depends on. The dependency map is the cautionary tale:
React Flow silently drops every edge whose source node has no source
`<Handle>`, so conditionally rendering the handle only for managed systems
erased ALL edges from read-only users' maps. Always render the handle and gate
its `isConnectable` / `isConnectableStart` (the drag-to-connect affordance)
on `useResourceAccess(...).canAccess(id)` instead.

## Keep the owning-team picker on the global rule

Editors that let a global admin create a resource owned by a chosen team (via
`TeamOwnershipPicker`'s `allowGlobal`) should keep using `useAccess(rule)` for
that specific flag: only a true global-manage holder may create a globally-owned
resource, whereas the derived create gate is also true for team-scoped creators.
Gate the picker's `allowGlobal` on `useAccess`, and the button/page on the create
procedure's fused mutation (`useGatedMutation`) or `useProcedureAccess`.

## Test it

Pin which persona may open which page, and render the page as a team member:

```tsx
import "@checkstack/test-utils-frontend/setup";
import { expect, it } from "bun:test";
import {
  expectGateMatrix,
  mockApi,
  renderPlugin,
  teamPersona,
} from "@checkstack/test-utils-frontend";

it("pins who may open the page", () => {
  expectGateMatrix({
    plugin: widgetsPlugin,
    expected: { [widgetsRoutes.routes.home.id]: ["admin", "editor", "viewer"] },
  });
});

it("offers Delete only for the granted widget", async () => {
  const view = await renderPlugin({
    plugin: widgetsPlugin,
    route: widgetsRoutes.routes.home,
    as: teamPersona({
      rules: [widgetResource.rules.read.qualifiedId],
      roles: { [widgetResource.type]: "editor" },
      accessibleIds: { [widgetResource.type]: ["w1"] },
    }),
    apis: [mockApi(WidgetsApi, { listWidgets: async () => widgets })],
  });
  await view.findByText("Alpha");
  expect(view.queryByText("Delete Beta")).toBeNull();
});
```

See [Frontend testing](/checkstack/developer-guide/testing/frontend-testing/).

## Enforcement: keep fusion the default

Two nets back up the derived model:

- A `checkstack/prefer-gated-mutation` lint rule nudges a raw
  `client.X.useMutation()` toward the fused `useGatedMutation` so authorization is
  welded to the call by default. Raw mutations are the deliberate exception -
  a global/admin action, or a per-ROW mutation gated as an array via
  `useResourceAccess` (one mutation instance, many rows, no single id to fuse).
  Suppress those with an `eslint-disable-next-line` carrying the reason.
- A dev/e2e-only runtime drift detector in `autoAuthMiddleware` logs when a real
  user is denied a global-only gate - the "shown-but-denied" signal for a UI that
  offered a control the backend rejects. It is a no-op in production.

For the backend contract these hooks mirror, see
[Teams and access control](/checkstack/developer-guide/backend/teams/).

## Explain missing access and show inherited access

Never silently hide a surface the caller is allowed to see. Two components from
`@checkstack/auth-frontend` replace the silence on detail pages and sections
(mount them once per page, never per table row):

- `MissingAccessNotice` renders one honest sentence ("You can view this incident
  but not edit it (needs the Editor role): ask an Owner of team Payments.") plus a
  "Why can't I?" link. Render it only when the verdict says the caller lacks access.
- `ResourceManagedBy` shows who looks after an object. Pass `inheritedFrom` for
  anything that follows its systems and it adds "via System X (Team Y, Responder)".

```tsx
const inheritedFrom = {
  parentType: catalogResourceTypes.system,
  parentIds: incident.systemIds, // stable reference: derive with useMemo if built per render
  kind: "operational", // incidents and maintenances: any system; configuration: every system
} as const;

{!canRespond && (
  <MissingAccessNotice
    subject="this incident"
    action="operate"
    resourceType={incidentResourceTypes.incident}
    resourceId={incident.id}
    inheritedFrom={inheritedFrom}
  />
)}
<ResourceManagedBy
  resourceType={incidentResourceTypes.incident}
  resourceId={incident.id}
  inheritedFrom={inheritedFrom}
/>
```

The platform never imports the domain: the domain frontend passes the parent type
and ids, and the platform resolves names and team roles itself.
