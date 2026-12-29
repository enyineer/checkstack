---
title: "Teams and resource-level access control"
description: "Group users into teams, grant resource-level access, and combine team access with role-based access control."
---

A caller may act on an object for one of two reasons: a global access rule from their role, or a role their team holds on that object. You declare how each procedure is scoped, and the platform decides both. This page explains the declaration, how teams pass their access on from a system, and how to test it.

> [!TIP]
> In a hurry? Read [Make a resource team-scoped](#make-a-resource-team-scoped) first, then pick a mode from [the table](#access-check-modes).

## Concepts

| Concept | Description |
|---------|-------------|
| **Team** | A named group of users, and of API applications |
| **Team member** | A user who belongs to a team |
| **Team manager** | A user who may change the team's members and settings |
| **Team role** | What a team may do with one object: Viewer, Responder, Editor or Owner |
| **Private marker** | Closes the way through global rules for one object: only team roles count |
| **Creator** | A team that may create objects of a type |

Every team role and private marker is one row of a single table in the auth plugin, `relation_tuple`: "`<subject>` has `<relation>` on `<object type>:<object id>`". Your plugin never reads or writes it.

An object without any row is not private, so global rules decide alone. That is the normal case. A private object without a team role denies everyone.

### Team roles and the actions they satisfy

A team's role on an object is checked against an **action**. The actions are the
rule levels (`read`, `operate`, `manage`) plus `share`, the owner-only act of
granting other teams access. The pure mapping lives in
`@checkstack/common` (`teamRolesSatisfying`):

| Action | Satisfied by |
|--------|--------------|
| `read` | viewer, responder, editor, owner |
| `operate` | responder, editor, owner |
| `manage` | editor, owner |
| `share` | owner |

A procedure's rule level picks the action: an `operate` rule is checked at
`operate` (a team Responder passes), a `manage` rule at `manage`. Every
`instanceAccess` mode, `auth.check`, `auth.listAccessibleObjectIds` and
`auth.hasAnyTypeGrant` accept `operate`. One owning team per object: making a team
`owner` demotes the previous owner to `editor`.

### Inheriting access through a system

Teams own systems, and the things attached to a system follow the team's role on
it. A plugin that owns such a type (incidents, maintenances, health
check assignments, SLOs, streams, ...) says so once, where it registers the
resource:

```ts
register(env) {
  const incidents = env.registerResource({
    resource: incidentResource,
    // operational: a role on ANY linked system covers read, operate and manage.
    // configuration: read needs any linked system, operate and manage need EVERY one.
    inherits: { parent: catalogSystemResource, kind: "operational" },
  });

  env.registerInit({
    schema,
    deps: {},
    init: async ({ database }) => {
      const service = new IncidentService(database);
      incidents.provide({
        // ONE set-based query each, over your own link table.
        links: {
          parentsOf: ({ childIds }) => service.listSystemIdsByIncident(childIds),
          childrenOf: ({ parentIds }) => service.listIncidentIdsBySystems(parentIds),
        },
      });
      // After EVERY committed change to an incident's links:
      // await incidents.linksChanged();
      // BEFORE an edit that removes links, with the systems it will have then:
      // await incidents.beforeLinksChange({ id, parentIds });
    },
  });
}
```

`catalogSystemResource` comes from `@checkstack/catalog-common`. Call
`linksChanged` after a create with links, an edit of the links and a delete, so
that every instance drops what it derived from them.

Call `beforeLinksChange` before an edit takes an object off a system, while the
old links are still stored. An object can be private, and reachable for its
teams, only through its systems. When no system is left, the platform first
writes that privacy and those roles onto the object itself. It throws when that
fails: do not write the edit then, or a private object would become visible.

Links can also follow something the parent's plugin edits: a status page shows
the systems of a group. Add `viaContainers` to `links` for that.
`childrenLosingLinks({ container, parentIds })` names the objects that would have
no system left once these systems leave the group or environment, and
`forgetLinks` drops links you cached. The catalog calls
`beforeLeave({ container, ids })` on its own registration before such an edit and
`regrouped()` after it.

The decision, one function (`evaluateAccess` in `@checkstack/common`), for a
child with linked systems:

1. **Private** when the child has its own privacy marker, or it has at least one
   linked system and every linked system is private. A private child is
   reachable only through a team role (direct, or on a linked system), whatever
   global rules the caller holds.
2. Otherwise the caller's global verdict **or** a team role. A team role is
   direct (a tuple on the child) or inherited: `read` needs a role on **any**
   linked system; `operate`, `manage` and `share` need a role on **any** linked
   system for an `operational` edge and on **every** one for a `configuration`
   edge.
3. A child with **no** linked system inherits nothing and gets direct grants only.

Everything is computed on read, from the shared database: `auth.check`,
`listAccessibleObjectIds` (the list post-filters), `hasAnyTypeGrant`,
`myTeamGrantTypes`, `myAccessibleTypes`, `myManageableTypes` and `listMyAccessibleResources` all
honor edges, so no plugin repeats the logic. There is deliberately **no
pod-local cache** of any decision. The one cached derivative is the anonymous
privacy filter's per-type private-id set (shared cache, key per type); it
includes children of private systems, and `linksChanged` (or a change of the
parent's privacy marker) invalidates it cluster-wide.

Checklist when making a type inherit:

1. Declare `inherits` (above), call `linksChanged` from every link mutation and
   `beforeLinksChange` before every edit that can remove a link.
2. Give the write procedures the right level: `operate` for what a Responder
   does (acknowledge, post updates, resolve), `manage` for configuration. A
   `create.parent` on `catalog.system` is checked at the create rule's level.
3. Delete any per-plugin "hide when the system is private" filter: privacy now
   propagates in the platform decision.
4. For a create, the owning team is optional: the creator's team role on the
   system already applies. Keep the optional `TeamOwnershipPicker`.
5. Test it end to end: a fake auth built on `evaluateAccess` driven through the
   real router (see [Test access](#test-access)).
6. Make `parentsOf` / `childrenOf` ONE set-based query each, and clean links to a
   deleted system (an orphan link would make the child need a role on a system
   that no longer exists).
7. When an edit can ADD a system to a configuration child, require manage on the
   added systems (the caller would otherwise lock themselves out). Use
   `findUnattachableSystems` from `catalog-common`; a platform package that
   cannot import it (status pages) checks `catalog.system` manage directly.

Two shapes worth knowing: a dependency edge has TWO parents (`[source, target]`),
so changing it needs the Editor role on both systems; and a status page has no
link table, its parents are the systems its widgets show, derived from the saved
layout through the shared-cache reference index (`linksChanged` runs after every
page write). Automations are not attached to a system and register no edge.

### Explaining a decision

`auth.explainAccess` answers "why can or can't this principal do that?" for a
capability, a procedure (with its input) or an object and action. It is a read
tool (`meta.ai`) and returns `{ allowed, summary, sources, blockers, missing }`:

```ts
const answer = await client.explainAccess({
  principal: { type: "team", id: teamId },
  target: { objectType: incidentResourceTypes.incident, objectId, action: "operate" },
});
// answer.sources: [{ kind: "inherited", label: "Team Payments via Checkout", ... }]
```

The verdict inside is the same `evaluateAccess`; the explanation only adds the
trace. The text is written for people: it names capabilities, never raw rule
ids, and the advice depends on who is asked about. A guest cannot hold roles, so
the fix is "turn the permission on under Visitors" (and which choice
includes it) or "not available to guests" when the capability is not
guest-safe; a role is told to add the capability to itself; a user or
application is told to give a role that includes it. The rule ids sit in an
`advanced` field on each source, blocker and option, shown under Advanced. A user may explain themselves; explaining anyone else needs
`auth.roles.read` plus `auth.users.read` (user, application) or
`auth.teams.read` (team). The delegation rule is pure (`canExplainPrincipal`) and
pinned by tests.

### Teams of the caller

The user on your handler's `context` carries their teams:

```typescript
interface RealUser {
  type: "user";
  id: string;
  email?: string;
  name?: string;
  accessRules?: string[];
  roles?: string[];
  teamIds?: string[];  // All teams the user belongs to
  credential?:        // Set when a token signed the request in, not the browser session
    | { kind: "personal-access-token"; tokenId: string }
    | { kind: "oauth-token"; scopes: readonly string[] };
}

interface ApplicationUser {
  type: "application";
  id: string;
  name: string;
  accessRules?: string[];
  roles?: string[];
  teamIds?: string[];  // Teams the application is assigned to
}
```

Do not decide access from `teamIds` yourself: declare a mode, or call the auth service.

## The auth procedures

The middleware calls these for you. You need them only for a screen of your own about teams, or for authorization that no mode expresses. The input and output of each are on the **API docs** page of your instance and in [`rpc-contract.ts`](https://github.com/enyineer/checkstack/blob/main/core/auth-common/src/rpc-contract.ts).

| Procedure | Who may call it | Purpose |
|-----------|-----------------|---------|
| `getTeams`, `getTeam` | Holders of `auth.teams.read` see every team, everyone else their own | Teams, their members and managers |
| `createTeam`, `deleteTeam` | `auth.teams.manage` | Create or delete a team. Deleting also removes every role it holds |
| `updateTeam`, `addUserToTeam`, `removeUserFromTeam`, `addTeamManager`, `removeTeamManager` | `auth.teams.manage`, or a manager of that team | Change a team |
| `listObjectRelations` | Handler decides: `auth.teams.read`, or a stake in the object | Teams with a role on an object, and whether it is public |
| `writeRelation`, `removeRelation`, `setObjectPublic` | `auth.teams.manage`, or a team with the Owner role on the object | Give or take a role (`viewer`, `responder`, `editor`, `owner`), make an object private |
| `listSubjectRelations`, `listTeamCreateGrants` | `auth.teams.read`, or a member of the team | What a team can reach and create |
| `getTeamCoverage` | `auth.teams.read`, or a member of the team | What a team inherits through its systems |
| `setCreateGrant` | `auth.teams.manage` | Let a team create objects of a type |
| `searchShareableResources` | Any signed-in user | Type-ahead over the objects the caller may share |
| `canCreate`, `listMyAccessibleResources` | Any signed-in user | What the caller's teams allow. In a frontend, use the [gates](/checkstack/developer-guide/frontend/access-gating/) instead |
| `explainAccess` | Any signed-in user about themselves | Why a decision came out as it did |

Services call `check`, `listAccessibleObjectIds`, `hasAnyTypeGrant`, `authorizeCreate`, `hasCreateCapability`, `setOwner`, `keepChildrenPrivate` and `deleteObjectRelations`. Reach the first three through `context.auth` in a handler.

### Before a parent object is deleted

An object attached to systems can be private, and reachable for its teams, only
through them. Whoever deletes a parent object calls `auth.keepChildrenPrivate`
FIRST, while the links still exist, and does not delete when the call fails. It
marks every attached object that is private right now as private itself, and
gives the parent's teams the role they reach on it. The catalog does this for
systems, the only parent type:

```ts
await authClient.keepChildrenPrivate({
  objectType: catalogResourceTypes.system,
  objectId: systemId,
});
```

### Clean up when an object is deleted

A delete procedure declares what it deletes, and the middleware removes the
team roles after the handler succeeded, for every caller and for bulk deletes:

```ts
deleteIncident: proc({
  userType: "user",
  access: [incidentAccess.incident.manage],
  instanceAccess: { by: "id", idParam: "id" },
  deletes: { resourceType: incidentResourceTypes.incident, idParam: "id" },
});

// Bulk: release the ids the output reports as deleted or notFound.
bulkDeleteIncidents: proc({
  // ...
  deletes: { resourceType: incidentResourceTypes.incident, resultsKey: "results" },
});
```

A delete that never passes through a procedure (a cascade, a GitOps
reconcile) can leave roles on objects that no longer exist. The auth plugin
sweeps them every six hours. It asks your [resource resolver](#provide-a-resource-resolver)
which ids it still knows, so a resolver must leave unknown ids out and throw when it
cannot answer.

## Scope a procedure

A procedure names the access rule it needs (`access`) and exactly one `instanceAccess` mode that says how the endpoint identifies its resource(s):

```typescript
// In contract definition (e.g., catalog-common/src/rpc-contract.ts)
import { proc, ResourceIdSchema } from "@checkstack/common";
import { catalogAccess } from "./access";

export const catalogContract = {
  // Single resource: the caller needs a grant on THIS system id
  getSystem: proc({
    userType: "public",
    access: [catalogAccess.system.read],
    instanceAccess: { by: "id", idParam: "systemId" },
    docs: { summary: "Get one system." },
    ai: { label: "Get system", effect: "read", description: "Get one system." },
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(SystemSchema.nullable()),

  // List: the handler filters in SQL with the caller's read scope
  listSystems: proc({
    userType: "public",
    access: [catalogAccess.system.read],
    instanceAccess: { by: "listFilter" },
    docs: { summary: "List systems." },
    ai: { label: "List systems", effect: "read", description: "List systems." },
  })
    .output(z.object({ systems: z.array(SystemSchema) })),
};
```

Resource types are derived from the access rule's `resource` and prefixed with the plugin id by the middleware, so `defineResource({ plugin: pluginMetadata, id: "system", ... })` in the catalog plugin scopes `catalog.system`.

### Access check modes

`instanceAccess` is a discriminated union on `by`: one variant per mode, so a
procedure names EXACTLY ONE mode and the compiler rejects stray fields. Resource
types are the branded `ResourceType` from `defineResource` (`resource.type`);
a platform package that cannot import the owning `*-common` uses
`foreignResourceType({ qualified })`.

| `by` | Fields | Description | Implementation |
|------|--------|-------------|----------------|
| `id` | `idParam` | Pre-handler check for one resource | Validates the caller's grant on `input[idParam]` before the handler runs, 403 if denied |
| `listFilter` | none | The owner turns the caller's grants into a DB filter | The middleware resolves a `ReadScope`; the handler applies it in SQL (`readScopeOf` + `readScopeSql`), so filtering happens BEFORE limit/offset and totals are exact |
| `record` | `key` | Post-handler filter for a record keyed by the rule's OWN resource ids | Filters `Record<resourceId, data>` to the keys the caller may read |
| `create` | `teamIdParam?`, `idField?`, `parent?`, `alsoAcceptCreatorOf?` | Pre-handler authorize + post-handler ownership write | Lets a team member with a create-capability grant create a resource owned by their team; writes the owning-team grant for the created id |
| `parent` | `type`, `action?`, `idParam` | Scope by access to a PARENT resource type (cross-plugin, single-hop) | Pre-check against the parent type's grants - "see X for system S iff you can see S" |
| `parentRecord` | `type`, `action?`, `key` | Same, for a record keyed by PARENT ids | Post-filters the record's keys against the parent type's grants |
| `bulk` | `idsParam` | Pre-handler partition of an id ARRAY for a bulk WRITE (mass delete / mass resolve) | Splits `input[idsParam]` into the caller's authorized subset and the denied remainder, exposed on `context.bulkAccess`; the handler mutates only authorized ids |
| `type` | `action?` | A no-instance utility or catalog endpoint a team-scoped manager still needs (strategy lists, editor helpers) | Allows the global rule OR any team grant of the rule's resource type |
| `object` | `typeParam`, `idParam`, `action?` | The resource type is itself an input (generic relation/grant endpoints) | Checks the caller's grant on the named type and id |
| `global` | none | Explicit opt-out of team scoping | Enforced purely at the global-rule level; no per-resource check. Do not use it for an endpoint a team-scoped manager needs; use `type` |

> [!IMPORTANT]
> **Access rules carry NO instance config; scoping is per-procedure.** `defineAccessRule()`
> / `defineResource()` define only the rule (id, level, description). Every procedure
> declares its own `instanceAccess`, and it is required by TYPE for any procedure
> gated on a rule that `defineResource` produced: the code does not compile
> without a mode. A deliberately global-only procedure says so with
> `instanceAccess: { by: "global" }`. The boot validator additionally checks that
> every input path a mode names exists.

#### Parent scoping (`parent`, `parentRecord`) - "for-system" reads

When an endpoint reads or acts on data *belonging to* another resource (an
incident/maintenance/SLO/health-status "for a system"), scope it by access to
that PARENT rather than by grants on its own type. The endpoint's own `access`
rule remains the feature-level global gate; the parent mode adds the per-resource
decision against the parent (consulting the parent's global rule AND the caller's
team grants on the parent).

```ts
// Single parent id in the input: pre-check (403 if the caller can't see it).
getIncidentsForSystem: proc({
  userType: "public",
  access: [incidentAccess.incident.read],
  instanceAccess: {
    by: "parent",
    type: catalogResourceTypes.system,
    action: "read",
    idParam: "systemId",
  },
}).input(z.object({ systemId: z.string() })) /* ... */,

// Output keyed by parent id: post-filter the record's keys.
getBulkIncidentsForSystems: proc({
  userType: "public",
  access: [incidentAccess.incident.read],
  instanceAccess: {
    by: "parentRecord",
    type: catalogResourceTypes.system,
    action: "read",
    key: "incidents",
  },
}) /* output: { incidents: Record<systemId, Incident[]> } */,
```

`action` defaults to `"read"`; use `"manage"` for mutations that require managing
the parent (e.g. associating a health check to a system).

> [!WARNING]
> The ids a mode checks must be of the type its grants are keyed on. A record
> keyed by SYSTEM ids (`getBulkSystemHealthStatus`, `getBulkRunStats`,
> `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, dependency
> `getBulkWarnings`) is `parentRecord` on `catalog.system`; `record` would check
> system ids against the rule's own type, which nobody can hold a grant on.
> The same holds for a single id: `getAggregatedHistory` (one check on one
> system) is `parent` on `catalog.system` with `idParam: "systemId"`.
> A mode that checks the rule's OWN type (`id`, `record`, `listFilter`, `bulk`,
> `type`, `create`) needs a rule from `defineResource`: a standalone
> `defineAccessRule` rule (such as `healthcheck.status`) names a type no grant
> is keyed on. An id parameter named after another team-scoped type (a
> `systemId` under an incident rule) belongs to `parent` / `parentRecord`.
> In this repository a conformance test checks both. In your own plugin, test
> the procedure with a [fake auth service](#test-access).

> [!NOTE]
> A `parent` / `parentRecord` gate proves the caller may read the SYSTEM, not
> every child object attached to it. A system-gated read that names individual
> health checks (`getSystemHealthStatus`, `getBulkSystemHealthStatus`,
> `getBulkSystemHealthMatrix`, `getSystemHealthOverview`,
> `getSystemCheckHeartbeats`, `getSystemAssociations`, and the embed widgets
> built on them) narrows its per-check entries in the handler with
> `statusVisibleCheckIds`: a team grant on the check, or the global
> `healthcheck.status` rule for a check that is not team-private. The system
> rollup `status` still covers every check on purpose (it names no check).

A read whose parent id is OPTIONAL (a cross-cutting feed such as health check
`getHistory` / `getRunStats`) fits no mode: `parent` cannot scope a call
without the id, and `{ by: "global" }` refuses every team-grant holder. Enforce
it in the handler instead: with the id, decide like `parent`; without it, deny
a caller with neither the rule nor any grant, and filter rows in SQL before
`LIMIT` / `OFFSET`. Keep the decision a pure function with a test per
principal and document it with an `accessNote`.

#### Paginated lists (`listFilter`)

A list the caller may only partly read must filter BEFORE `LIMIT` / `OFFSET`,
or a team-scoped caller gets short pages and a wrong `total`. `by: "listFilter"`
makes that structural. The middleware asks auth for the caller's `ReadScope`
(`resolveReadScope`) and puts it on the context:

```ts
type ReadScope =
  | { kind: "all"; except: readonly string[] } // global rule: everything but private objects without a grant
  | { kind: "ids"; ids: readonly string[] }; // team grants: exactly these ids
```

Services receive the scope and apply it in the query. A service caller gets an
unrestricted scope, a caller with neither the global rule nor any grant gets a
categorical 403 (not a silent empty page), and an auth error fails closed.

```ts
// contract: instanceAccess: { by: "listFilter" }
listIncidents: os.listIncidents.handler(async ({ input, context }) => {
  const { items, total } = await service.listIncidentPage({
    filters: input,
    scope: readScopeOf({ context }), // the handler MUST read it; the middleware 500s otherwise
    limit: input.limit,
    offset: input.offset,
  });
  return { items, total, limit: input.limit, offset: input.offset };
});

// service: readScopeSql({ scope, column }) adds the predicate to the SQL;
// filterIdsByReadScope({ scope, ids }) (from @checkstack/common) does the same in memory.
```

A listFilter procedure names exactly ONE access rule (the type the scope is
resolved for). Order on a deterministic key (for example `createdAt desc, id desc`)
so pages never overlap or skip rows. A server-side consumer that needs the whole
set (a status-page widget, a dashboard snapshot) reads every page with
`collectAllPages` from `@checkstack/common`; a frontend uses `useAllPagesQuery`
from `@checkstack/frontend-api`. Both report `truncated` instead of dropping rows
silently.

#### Bulk WRITE authorization (`bulk`) - mass delete / mass resolve

A bulk WRITE that acts on an ARRAY of ids (mass delete, mass resolve/complete)
cannot use the other modes: `id` is a single pre-check that THROWS on the
first unauthorized id (no partial success); `record` is a post-filter that runs
AFTER the handler already mutated everything (fail-open for a write); `global`
would exclude team-scoped users. `bulk` is the correct mode: BEFORE the handler
runs, the middleware resolves `input[idsParam]`, splits it into the caller's
manageable subset (global rule OR per-id team grant) and the denied remainder,
and exposes both on `context.bulkAccess[idsParam]` as
`{ authorizedIds, deniedIds }`. It fails CLOSED - when the lookup
fails, the call fails with `SERVICE_UNAVAILABLE` and nothing is changed - and a
team-scoped caller is never rejected up front; they simply receive only their
granted ids. A private object is denied to a holder of the global rule too, as
in the single-item call. Repeated ids are counted once, and a request that names
more than 10,000 ids is refused with `BAD_REQUEST`.

```ts
// contract
const bulkDeleteIncidents = proc({
  userType: "authenticated",
  access: [incidentAccess.incident.manage],
  instanceAccess: { by: "bulk", idsParam: "ids" },
  // ... docs, ai
})
  .route({ method: "POST" })
  .input(z.object({ ids: z.array(z.string()).min(1) }))
  .output(z.object({ results: z.array(BulkIncidentActionResultSchema) }));

// handler: act ONLY on authorizedIds, report deniedIds as forbidden
bulkDeleteIncidents: os.bulkDeleteIncidents.handler(async ({ input, context }) => {
  const { authorizedIds, deniedIds } = context.bulkAccess?.ids ?? {
    authorizedIds: [],
    deniedIds: input.ids, // no partition => fail closed
  };
  const results: BulkIncidentActionResult[] = [];
  for (const id of authorizedIds) results.push({ id, status: await deleteOne(id) });
  for (const id of deniedIds) results.push({ id, status: "forbidden" });
  return { results };
}),
```

The handler MUST wrap each id in try/catch so one failure never aborts the batch,
and MUST run the per-id post-mutation sequence (cache invalidate, signal,
notification) for every success so dashboards and the status page stay
consistent. Return a per-id result so the frontend can report partial success
(e.g. "3 deleted, 1 skipped").

#### Keying: the id must match the grant's `resourceId`

A grant row is `(resourceType, resourceId, teamId, ...)` where `resourceType` is the qualified
`{pluginId}.{resource}` and `resourceId` is the value the frontend `TeamAccessEditor` writes (the
resource's own id). Your `idParam` (`id`), each scoped row's id (`listFilter`), and each record key
(`record`) MUST resolve to that same id, or scoping silently never matches. A common mistake (fixed
across the core plugins) is keying a mutation on `systemId` when grants are stored per-object-id:
give such mutations `instanceAccess: { by: "id", idParam: "id" }`.

#### Bulk record endpoints (`record`, `parentRecord`)

For endpoints that return data keyed by resource IDs, use `record` when the keys
are the rule's own resource ids (incident updates keyed by incident id) and
`parentRecord` when they are parent ids (statuses keyed by system id):

```typescript
getBulkSystemHealthStatus: proc({
  userType: "public",
  access: [healthCheckAccess.status],
  // Keys are SYSTEM ids, so the filter checks read on catalog.system.
  instanceAccess: {
    by: "parentRecord",
    type: catalogResourceTypes.system,
    action: "read",
    key: "statuses",
  },
  // ... docs, ai
})
  .input(z.object({ systemIds: z.array(z.string()) }))
  .output(z.object({
    statuses: z.record(z.string(), HealthStatusSchema),
  })),
```

The middleware automatically filters the `statuses` record, removing keys the user doesn't have access to.

#### Create endpoints and team ownership (create mode)

Creation is special: there is no existing resource id to check, and a team member who lacks the global
`manage` rule should still be able to create a resource **owned by their team**. Declare create mode on
the create procedure:

```typescript
createConfiguration: proc({
  userType: "authenticated",
  access: [healthCheckAccess.configuration.manage],
  // teamIdParam: optional input field naming the requested owning team (default "teamId")
  // idField: response field carrying the created resource id (default "id")
  instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
  // ... docs, ai
})
  .input(CreateHealthCheckConfigurationSchema.extend({ teamId: z.string().optional() }))
  .output(HealthCheckConfigurationSchema),
```

The middleware then, for each create call:

1. **Authorizes** the create via `auth.authorizeCreate`:
   - a caller with global `manage` may create globally (no owner) or, by passing `teamId`, on behalf
     of any team;
   - a caller **without** global manage may create only if one of their teams holds a **create-capability
     grant** for this resource type (see below). The owning team is resolved automatically when there is
     exactly one eligible team, or must be chosen via `teamId` (otherwise a `400
     OWNER_TEAM_REQUIRED` is returned); no eligible team yields `403`. The call returns
     `{ ownerTeamId, isPrivate }`.
2. **Writes ownership** after the handler succeeds: the resolved team gets the `owner` relation for the
   created id via `auth.setOwner`, and (unless `isPrivate`) the object stays globally readable. The new
   resource is **team-managed but globally readable by default** - the owning team can change it, while
   anyone with the global read rule (e.g. anonymous on a public status page) can still see it. Privacy is
   an explicit opt-in (write the private marker via `setObjectPublic({ isPublic: false })`) set later via
   the "Who can manage this" editor.

The create handler needs no ownership code - just accept (and ignore) the optional `teamId` so it is
not persisted to the resource row. The owner write re-throws on failure, so a create never silently
yields an unowned resource.

##### Create-capability grants

Membership alone does **not** grant the authority to create - that is deliberate, so teams used purely
for grouping never gain create rights. An admin grants a team create-capability for a resource type via
`auth.setCreateGrant({ objectType, teamId, allowed: true })` (and lists a team's grants with
`listTeamCreateGrants`), or from the **Resource creation** section of the team management dialog.
Absent a grant, creation stays admin/global-only. The platform enumerates the create-capable resource
types via `auth.getResourceKinds` (derived from the contracts). Only **parent-less** creates are
enumerated: a create with a `parent` gate (below) is authorized via manage on the parent, so offering a
per-type toggle for it would be redundant and is deliberately excluded.

##### Parent-gated creation (e.g. "for a system")

A resource that belongs to a parent (an incident or maintenance is "for" one or more systems) can be
gated on **access to that parent** instead of a per-type create-capability grant. Declare a
`parent` on the create config:

```typescript
createIncident: proc({
  userType: "authenticated",
  access: [incidentAccess.incident.operate],
  instanceAccess: {
    by: "create",
    teamIdParam: "teamId",
    idField: "id",
    // Whoever may respond to incidents on the system(s) may create one for them.
    parent: { type: catalogResourceTypes.system, idParam: "systemIds" },
  },
  // ... docs, ai
})
  .input(CreateIncidentInputSchema) // includes systemIds + optional teamId
  .output(IncidentWithSystemsSchema),
```

When `parent` is set, the middleware authorizes the create if the caller holds a role on **all** referenced
parent ids (`idParam` may resolve to a single id or an array) that is strong enough for the level of the
create rule: an `operate` rule needs a Responder on each system, a `manage` rule an Editor. No
create-capability grant is needed, and the result stays globally readable.

Because a parent-gated create needs no per-type grant, its type does **not** appear in the **Resource
creation** toggles (`getResourceKinds` marks it non-create-capable). Grant creation for these types by
giving the team that role on the parent (e.g. the system), not a create toggle. A type that has
BOTH a parent-gated and a parent-less create procedure is still enumerated (the parent-less path needs
the grant).

The same rule applies on **update**: `updateIncident` / `updateMaintenance` are scoped by the record's
own grant (`by: "id"`), so the handler additionally requires **manage** on every system that the
update newly ADDS to `systemIds` (`findUnattachableSystems` from `@checkstack/catalog-common`).
Systems that were already attached need no check, and a caller with the plugin's global manage rule
may still reference any system. Without this, a team manager of one incident could attach systems
they cannot manage.

#### Handler-enforced catalog visibility

Some endpoints act on catalog systems they do not own and narrow or refuse access in the handler,
using `filterCatalogIdsForCaller` from `@checkstack/catalog-common` (global rule or team grant,
team-private objects hidden from outsiders, anonymous callers via the anonymous role with
team-private objects always hidden, services trusted, fails closed):

| Endpoint | Handler-enforced rule |
|----------|-----------------------|
| `dependency.updateDependency` / `deleteDependency` | The edge's `sourceSystemId` must equal the authorized `systemId` (`NOT_FOUND` otherwise). |
| `dependency.createDependency` | The caller must be able to read the target system. |
| `dependency.listSystemDependencies` / `listDependencies` | Edges to systems the caller cannot read are omitted. |
| `slo.listObjectives` / `getStreaks` / `getRecentMilestones` | Rows are narrowed to readable SLOs on readable systems. |
| `catalog.listGroups` / `getEntities` / `listSystemGroups` | Group `systemIds` omit unreadable systems (counted in `hiddenSystemCount`). |
| `catalog.addSystemToGroup` | The caller must also be able to read the target group. |
| `command.search` | Search providers filter entity results through `filterAccessibleIds`. |

Each rule carries an `accessNote` on its procedure and is pinned by behavioral tests.

### Meaningful authorization errors (not silent empties)

Record endpoints post-filter their output; list endpoints filter in the query. The middleware distinguishes a caller who is
**categorically unauthorized** (no global access rule AND no team grant of the required level for the
resource type) from one who is **legitimately scoped to an empty set**:

- categorically unauthorized authenticated caller → **`403 FORBIDDEN`** with a structured body
  `{ reason: "resource_scope_denied", resourceType, requiredAccess, missingGlobalRule, hint }`;
- legitimately scoped caller → **`200`** with the accessible subset (possibly empty);
- anonymous callers on `userType: "public"` endpoints are **never** `403`'d (status pages keep
  rendering an empty list).

This means an API key or service account whose scope lacks the resource's read rule receives an
actionable `403` naming the missing rule, instead of a silently-empty `200`.

### How the decision is made

`evaluateAccess` in `@checkstack/common` decides every case. It is the function described under [Inheriting access through a system](#inheriting-access-through-a-system): a private object needs a team role, any other object a global rule or a team role.

#### Anonymous callers and private objects

Anonymous callers hold no team grants, so the same rules reduce to: an object is
visible to an anonymous caller when the anonymous role holds the global rule
**and** the object is not private. The middleware applies this on every
anonymous `id`, `listFilter`, `record`, `parent` and `parentRecord` check through
`AuthService.filterPublicObjectIds`:

```typescript
filterPublicObjectIds(params: {
  objectType: string;
  objectIds: string[];
}): Promise<string[]>; // the ids WITHOUT the private marker, order preserved
```

Handler-enforced fallbacks (`filterCatalogIdsForCaller`, the command-palette
`filterAccessibleIds`, the SLO read filter, and the health-check status run
filter) call it too, so a private object is hidden from anonymous visitors on
every read path. Public (non-private) objects stay visible exactly as before.

The lookup fails closed: if privacy cannot be determined, an anonymous caller
sees none of the objects.

> [!WARNING]
> A `parent` read checks the PARENT, not the child. A child with its own private
> marker is still returned by a read that is gated on its system. Drop private
> children in the handler with `keepReadableObjects` from `@checkstack/backend-api`.
> The other direction works by itself: when your type inherits, a child whose
> systems are all private is private too.

## Make a resource team-scoped

### Declare the resource and the modes

`defineResource` builds the access rules and the resource type from one id, so both always agree. Give every procedure on that type exactly one `instanceAccess` mode:

```typescript
// plugins/myplugin-common/src/access.ts
import { defineResource } from "@checkstack/common";

export const itemResource = defineResource({
  plugin: pluginMetadata,
  id: "item",
  label: "Item",
  labelPlural: "Items",
  levels: { read: { description: "..." }, manage: { description: "..." } },
});
export const myPluginAccess = { item: itemResource.rules };
export const myPluginResourceTypes = { item: itemResource.type };

// plugins/myplugin-common/src/rpc-contract.ts
export const myPluginContract = {
  getItem: proc({
    userType: "user",
    access: [myPluginAccess.item.read],
    instanceAccess: { by: "id", idParam: "id" },
    docs: { summary: "Get one item." },
    ai: { label: "Get item", effect: "read", description: "Get one item." },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(ItemSchema),

  listItems: proc({
    userType: "user",
    access: [myPluginAccess.item.read],
    instanceAccess: { by: "listFilter" },
    docs: { summary: "List items." },
    ai: { label: "List items", effect: "read", description: "List items." },
  })
    .output(z.object({ items: z.array(ItemSchema) })),
};
```

### Filter the list in SQL

`listFilter` does not filter your output. Read the scope and apply it before `LIMIT`; a handler that forgets gets a 500, never an unfiltered list:

```ts
listItems: os.listItems.handler(async ({ input, context }) => {
  const scope = readScopeOf({ context });
  const where = readScopeSql({ scope, column: items.id });
  // use `where` in BOTH the page query and the count
}),
```

### Show who can change it

Add `@checkstack/auth-frontend` to your frontend package and render the editor for an existing item:

```tsx
import { TeamAccessEditor } from "@checkstack/auth-frontend";
import { myPluginResourceTypes } from "@acme/myplugin-common";

export const ItemEditor = ({ item }) => {
  return (
    <Dialog>
      {/* ... form fields ... */}
      {item?.id && (
        <TeamAccessEditor
          resourceType={myPluginResourceTypes.item}
          resourceId={item.id}
          compact
          expanded
        />
      )}
    </Dialog>
  );
};
```

### Provide a resource resolver

Team grants are stored as opaque `(resourceType, resourceId)` rows. So the Teams
admin page can show a team's grants **by name** and offer a search picker to add
one, give the `registerResource` registration a `ResourceResolver` from `init`.
The auth backend reads it through a host service - no reverse dependency on your
plugin.

```ts
import { inArray, ilike } from "drizzle-orm";

register(env) {
  const registration = env.registerResource({ resource: itemResource });

  env.registerInit({
    schema,
    deps: {},
    init: async ({ database }) => {
      const db = database as SafeDatabase<typeof schema>;
      registration.provide({
        resolver: {
          // Resolve grant ids -> what to show (unknown ids may be omitted).
          resolve: async ({ ids }) => {
            if (ids.length === 0) return new Map();
            const rows = await db
              .select({ id: schema.items.id, name: schema.items.name })
              .from(schema.items)
              .where(inArray(schema.items.id, ids));
            return new Map(rows.map((r) => [r.id, { id: r.id, name: r.name }]));
          },
          // Power the "grant a team access to a resource" picker.
          search: async ({ query, limit }) => ({
            items: await db
              .select({ id: schema.items.id, name: schema.items.name })
              .from(schema.items)
              .where(ilike(schema.items.name, `%${query}%`))
              .limit(limit),
            // Optional: how many match in total, when it is cheap to know.
            // total: ...,
          }),
        },
      });
    },
  });
}
```

A resolved resource is `{ id, name, subtitle?, icon?, url?, archived? }`; only
`id` and `name` are required. `search` resolves `{ items, total? }`: `total` is the
number of matches when the resolver knows it cheaply (the picker can then say
"20 of 134"); leave it out otherwise. A resolver that only knows names can wrap
its map with `namesToResources({ names })`. The platform sets the resolver's
`readAccess` (the resource's own read `AccessRule`) from the resource definition.

A resolver error shows the role as an entry without a name, never as an error
page.

## Test access

Call the procedure through `callRouter` as each kind of caller. It runs the real access middleware, so the test fails when the contract declares the wrong mode:

```ts
import { expect, it } from "bun:test";
import { callRouter, callRouterError, teamPrincipal, userPrincipal } from "@checkstack/test-utils-backend";
import { itemResource } from "@acme/myplugin-common";

it("lets a team read only the items it has a grant on", async () => {
  const team = teamPrincipal({
    grants: [{ objectType: itemResource.type, objectId: "item-1", role: "viewer" }],
  });

  await callRouter({ procedure: router.getItem, input: { id: "item-1" }, as: team });

  const denied = await callRouterError({
    procedure: router.getItem,
    input: { id: "item-2" },
    as: team,
  });
  expect(denied).toMatchObject({ code: "FORBIDDEN" });
});

it("refuses a signed-in user without the rule", async () => {
  const denied = await callRouterError({
    procedure: router.getItem,
    input: { id: "item-1" },
    as: userPrincipal(),
  });
  expect(denied).toMatchObject({ code: "FORBIDDEN" });
});
```

For a type that inherits from a system, `createInheritanceWorld` from the same package adds systems and links.

See [Backend test utilities](/checkstack/developer-guide/testing/backend-utilities/) for the other principals.

## Troubleshooting

### Access denied although no team is listed

Check that:
1. The user holds the access rule of the procedure, or a team role on the object that covers its level.
2. The object is not private. A private object ignores the global rule: only a team role on it (or on its system) opens it.

### List endpoints not filtering

Verify:
1. `by: "listFilter"` is on the procedure
2. The handler applies `readScopeOf({ context })` in its page query and its count

### Team not appearing in grants

Ensure:
1. Team exists in the database
2. The user holds `auth.teams.manage`, or their team owns the resource
3. The frontend passes the resource type (`myPluginResourceTypes.item`, that is `myplugin.item`), not just `item`
