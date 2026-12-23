---
title: "Teams and Resource-Level Access Control"
description: "Group users into teams, grant resource-level access, and combine team-based RLAC with role-based access control."
---

## Overview

Checkstack provides a comprehensive **Teams** system for organizing users and controlling access to resources. Teams enable:

- **Group Management**: Organize users into logical groups (e.g., "Platform Team", "API Developers")
- **Resource-Level Access Control (RLAC)**: Grant teams specific access on individual resources
- **Granular Access Rules**: Support for read, manage, and exclusive access modes

This system complements the existing role-based access control (RBAC) by adding resource-level granularity.

## Architecture

### Core Concepts

| Concept | Description |
|---------|-------------|
| **Team** | A named group of users with optional description |
| **Team Member** | A user belonging to a team |
| **Team Manager** | A user who can manage team membership and settings |
| **Resource Grant** | An access entry linking a team to a specific resource |

### Database Schema

Team membership lives in `team` / `userTeam` / `applicationTeam` / `teamManager`.
The entire **resource-access layer is a single relation-tuple store** - 
`relation_tuple` - that replaced the older `resource_team_access` (read/manage),
`resource_access_settings` (teamOnly), and `resource_create_grant` tables.

```text
┌──────────────┐     ┌──────────────┐     ┌──────────────────────────────┐
│    team      │     │   userTeam   │     │        relation_tuple        │
├──────────────┤     ├──────────────┤     ├──────────────────────────────┤
│ id (PK)      │────▶│ teamId (FK)  │     │ object_type   (PK)           │
│ name         │     │ userId (FK)  │     │ object_id     (PK)  ("*"=type)│
│ description  │     └──────────────┘     │ relation      (PK)           │
└──────────────┘     ┌──────────────┐     │ subject_type  (PK)  team|public│
                     │ teamManager  │     │ subject_id    (PK)  teamId|"*" │
┌──────────────────┐ ├──────────────┤     └──────────────────────────────┘
│ applicationTeam  │ │ teamId (FK)  │
├──────────────────┤ │ userId (FK)  │   relation ∈ viewer | responder | editor | owner | creator
│ applicationId    │ └──────────────┘   (owner ⊃ editor ⊃ responder ⊃ viewer)
│ teamId (FK)      │
└──────────────────┘
```

One row means **"`<subject>` has `<relation>` on `<object>`"**:

- A **team** subject with `viewer` (read), `responder` (read+operate), `editor`
  (read+operate+manage), or `owner` (editor, and may share) on a concrete object
  `{objectType}:{objectId}`.
- A **team** with `creator` on the type-level object `{objectType}:*` - the
  authority to create resources of that type.
- The special **`public:*`** subject with a `private` relation is the **privacy
  marker**: its *presence* closes the global RBAC path for that object (the old
  `teamOnly = true`, team grants only); its *absence* (the default) keeps the
  object globally readable. Privacy is an explicit marker rather than "absence
  of a public marker" so that a private object with zero team grants still
  denies everyone, preserving the old fail-closed invariant.

> [!NOTE]
> `relation_tuple` is the single source of truth for resource access. `is_owner`
> became the `owner` relation (one owner per object, partial-unique); read/manage
> became `viewer`/`editor`; teamOnly became the presence/absence of the private
> marker; create-capability became `creator` tuples. `subject_id` is polymorphic,
> so the table has no FK - team deletion clears the team's tuples explicitly.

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
`auth.hasAnyTypeGrant` accept `operate`. `writeRelation`, `removeRelation` and
`setObjectPublic` are gated on `share`. One owning team per object: making a team
`owner` demotes the previous owner to `editor`.

### Inheriting access through a system

Teams own systems, and the things attached to a system follow the team's role on
it. A **domain plugin** that owns such a type (incidents, maintenances, health
check assignments, SLOs, streams, automations, ...) registers one **inheritance
edge**. The auth backend stays free of domain imports: it only consults the
registry while deciding access.

```ts
import { incidentResourceTypes } from "@checkstack/incident-common";

// in the plugin's init, with `resourceResolverRegistry` from coreServices
resourceResolverRegistry.inheritance.register({
  childType: incidentResourceTypes.incident, // "incident.incident"
  parentType: "catalog.system",
  // operational: any linked system covers read, operate and manage.
  // configuration: read needs any linked system, operate/manage need every one.
  kind: "operational",
  // ONE set-based query each, over the plugin's own link table.
  parentsOf: ({ childIds }) => service.listSystemIdsByIncident(childIds),
  childrenOf: ({ parentIds }) => service.listIncidentIdsBySystems(parentIds),
});

// After EVERY committed change to a child's links (create with links, edit the
// links, delete), tell the registry so derived data is dropped on every pod:
await resourceResolverRegistry.inheritance.linksChanged({
  childType: incidentResourceTypes.incident,
});
```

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

Queries per call, for N children of one type: `check` is 1 read of the child's
tuples plus the plugin's `parentsOf` plus 1 read of the parents' tuples;
`listAccessibleObjectIds` is the same three for the whole batch (not N);
`hasAnyTypeGrant` is 1; `listObjectsForTeams` with `inheritedAction` adds the
teams' roles on systems plus `childrenOf` (and `parentsOf` for configuration
write actions).

Checklist when making a type inherit:

1. Register the edge (above) and call `linksChanged` from every link mutation.
2. Give the write procedures the right level: `operate` for what a Responder
   does (acknowledge, post updates, resolve), `manage` for configuration. A
   `create.parent` on `catalog.system` is checked at the create rule's level.
3. Delete any per-plugin "hide when the system is private" filter: privacy now
   propagates in the platform decision.
4. For a create, the owning team is optional: the creator's team role on the
   system already applies. Keep the optional `TeamOwnershipPicker`.
5. Test it end to end: a fake auth built on `evaluateAccess` driven through the
   real router (see `core/incident-backend/src/team-inheritance.test.ts`, or
   build the world with `createInheritanceWorld` from
   `@checkstack/test-utils-backend`).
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
  target: { objectType: "incident.incident", objectId, action: "operate" },
});
// answer.sources: [{ kind: "inherited", label: "Team Payments via Checkout", ... }]
```

The verdict inside is the same `evaluateAccess`; the explanation only adds the
trace. The text is written for people: it names capabilities, never raw rule
ids, and the advice depends on who is asked about. A guest cannot hold roles, so
the fix is "turn the capability on under Guest access" (and which guest goal
includes it) or "not available to guests" when the capability is not
guest-safe; a role is told to add the capability to itself; a user or
application is told to give a role that includes it. The rule ids sit in an
`advanced` field on each source, blocker and option, shown under Advanced. A user may explain themselves; explaining anyone else needs
`auth.roles.read` plus `auth.users.read` (user, application) or
`auth.teams.read` (team). The delegation rule is pure (`canExplainPrincipal`) and
pinned by tests.

### User Identity Enrichment

When a user authenticates, their team memberships are automatically loaded and included in their identity:

```typescript
interface RealUser {
  type: "user";
  id: string;
  accessRules?: string[];
  roles?: string[];
  teamIds?: string[]; // All teams the user belongs to
  credential?:        // Set when a token signed the request in, not the browser session
    | { kind: "personal-access-token"; tokenId: string }
    | { kind: "oauth-token"; scopes: readonly string[] };
}

interface ApplicationUser {
  type: "application";
  id: string;
  name: string;
  accessRules?: string[];
  teamIds?: string[]; // Teams the application is assigned to
}
```

This enrichment happens in:
- `auth-backend/src/utils/user.ts` → `enrichUser()` for real users
- `auth-backend/src/index.ts` → Application authentication for API keys

## API Reference

### Team Management Endpoints

All team endpoints require the `auth.teams.manage` access rule unless noted.

#### `getTeams`
Lists all teams with member count and manager status for the current user.

```typescript
// Returns
{
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  isManager: boolean;  // Current user is a manager of this team
  systemCount: number; // Systems the team looks after, counted in one grouped query
}[]
```

#### `getTeamCoverage`
What a team inherits through the systems it looks after, for the team page's "Also covers" line. Visible to anyone who may see the team.

```typescript
// Input: { teamId }
// Returns
{
  parentTypes: string[];                          // parent types registered by inheritance edges, e.g. ["catalog.system"]
  covers: { resourceType: string; count: number }[]; // distinct children per type, zero counts omitted
}
```

The parent type comes from the inheritance registry, so the UI never hard-codes "system".

#### `searchShareableResources`
Type-ahead over resources of one type that the caller may SHARE (admin, the type's global manage rule, or Owner of the instance). Used by the team page's "add a system" picker, because `searchResources` is admin only.

```typescript
// Input: { resourceType, query, limit? }
// Returns: { results: { id: string; name: string }[] }
```

#### `getTeam`
Gets detailed information about a specific team including members.

```typescript
// Input
{ teamId: string }

// Returns
{
  id: string;
  name: string;
  description: string | null;
  members: { id: string; name: string; email: string }[];
  managers: { id: string; name: string; email: string }[];
} | undefined
```

#### `createTeam`
Creates a new team. The creating user is automatically added as a manager.

```typescript
// Input
{
  name: string;
  description?: string;
}

// Returns
{ id: string; name: string }
```

#### `updateTeam`
Updates team name or description.

```typescript
// Input
{
  id: string;
  name?: string;
  description?: string;
}
```

#### `deleteTeam`
Deletes a team and all associated grants (via database cascade).

```typescript
// Input
{ id: string }
```

### Team Membership Endpoints

> [!NOTE]
> **Authorization.** The membership and manager mutations (`addUserToTeam`,
> `removeUserFromTeam`, `addTeamManager`, `removeTeamManager`) and `updateTeam`
> are gated at the contract level on `auth.teams.read`, and the handler then
> calls `assertTeamManagementAccess`, which allows the request if the caller
> holds the global `auth.teams.manage` rule **or** is a manager of that specific
> team. This is what lets a **team manager** run their own team without global
> admin. `createTeam` and `deleteTeam` require the global `auth.teams.manage`
> rule (admin-only). Granting a team access to a resource (`writeRelation`,
> `setObjectPublic`) and create-capability (`setCreateGrant`) also require
> `auth.teams.manage`. When you add a new
> team-management endpoint, gate it on `auth.teams.read` and call
> `assertTeamManagementAccess` if per-team managers should be able to use it;
> gate it on `auth.teams.manage` for admin-only operations.

#### `addUserToTeam`
Adds a user to a team.

```typescript
// Input
{ teamId: string; userId: string }
```

#### `removeUserFromTeam`
Removes a user from a team.

```typescript
// Input
{ teamId: string; userId: string }
```

#### `addTeamManager`
Grants manager privileges to a team member.

```typescript
// Input
{ teamId: string; userId: string }
```

#### `removeTeamManager`
Revokes manager privileges from a team member.

```typescript
// Input
{ teamId: string; userId: string }
```

### Relation-tuple access API

The resource-access layer is the **generic relation-tuple API**. Every procedure addresses an object as
`{objectType}:{objectId}`, where `objectType` is the qualified
`{pluginId}.{resource}` and `objectId` is the resource's own id (or `"*"` for a
type-level `creator` grant). These signatures are transcribed from
[`core/auth-common/src/rpc-contract.ts`](https://github.com/enyineer/checkstack/blob/main/core/auth-common/src/rpc-contract.ts);
that contract is the source of truth.

#### Admin UI procedures (`userType: "authenticated"`)

These power the "Who can change this" editor and the Teams page. Read at
`auth.teams.read`; writes at `auth.teams.manage`.

##### `listObjectRelations`
Team relations on an object plus its public flag.

```typescript
// Input
{ objectType: string; objectId: string }

// Returns
{
  teams: { teamId: string; teamName: string; relation: "viewer" | "editor" | "owner" }[];
  isPublic: boolean;
}
```

##### `writeRelation`
Set a team's access relation on an object, replacing any it already holds there.

```typescript
// Input
{
  objectType: string;
  objectId: string;
  teamId: string;
  relation: "viewer" | "editor";  // read vs read+manage
}
```

##### `removeRelation`
Remove all of a team's access relations on an object.

```typescript
// Input
{ objectType: string; objectId: string; teamId: string }
```

##### `setObjectPublic`
Toggle the privacy marker. `isPublic:
true` opens the global RBAC path; `false` closes it (team grants only).

```typescript
// Input
{ objectType: string; objectId: string; isPublic: boolean }
```

##### `listSubjectRelations`
All concrete-object grants held by a team, for the per-team grant list on the
Teams page. `objectId` is opaque; resolve
display names via `resolveResourceNames`.

```typescript
// Input
{ teamId: string }

// Returns
{
  grants: { objectType: string; objectId: string; relation: "viewer" | "editor" | "owner" }[];
}
```

##### `setCreateGrant` / `listTeamCreateGrants`
Grant or revoke a team's `creator` capability for a resource type, and list the
types a team may create.

```typescript
// setCreateGrant: input
{ objectType: string; teamId: string; allowed: boolean }

// listTeamCreateGrants: input
{ teamId: string }

// listTeamCreateGrants: returns
{ resourceTypes: string[] }
```

##### `canCreate` / `listMyAccessibleResources`
Frontend-facing capability queries for the CURRENT caller, so the UI can show
exactly the create and per-resource actions the backend would authorize. Both
resolve ONLY the team-derived (ReBAC) grants (`hasGlobalAccess: false`); the
frontend ORs the global RBAC rule on top via `useAccess`. They are the
authenticated mirrors of the S2S `authorizeCreate` / `listAccessibleObjectIds`.

```typescript
// canCreate: may the caller create this type via a team grant?
// True when a team of theirs holds a `creator` grant on `objectType`, OR on any
// `alsoAcceptCreatorOf` sibling type (see below), OR (when parentType is given)
// manages at least one object of `parentType`.
// Input
{ objectType: string; parentType?: string; alsoAcceptCreatorOf?: string[] }

// Returns
{ allowed: boolean }

// listMyAccessibleResources: which of these ids may the caller act on?
// Input
{ objectType: string; resourceIds: string[]; action: "read" | "manage" }

// Returns
{ accessibleIds: string[] }
```

##### `hasCreateCapability` (S2S)

The single, strict definition of "can this caller create this type": true only
when one of the caller's teams holds a type-level `creator` grant on `objectType`
(an instance `editor`/`owner` grant does NOT count). It backs the
`create.alsoAcceptCreatorOf` seam (below) and the `canCreate` verdict, so the
backend gate and the frontend button agree by construction.

```typescript
// Input
{ userId: string; userType: "user" | "application"; objectType: string }

// Returns
{ hasCapability: boolean }
```

##### The `create.alsoAcceptCreatorOf` sibling gate

A create procedure normally requires a `creator` grant on its OWN type. Two seams
widen that without weakening it:

- `create.parent: { resourceType, idParam }` - MANAGE on a parent INSTANCE named
  in the payload authorizes the create (e.g. an incident "for" a system).
- `alsoAcceptCreatorOf: [type, ...]` (on `by: "create"`) - a `creator` grant on a SIBLING TYPE
  authorizes the create, no instance needed. This is "sibling self-service": a
  caller who may create `catalog.system` may also create `catalog.group` /
  `catalog.environment`. It is strictly the type-level `creator` grant (an
  instance manage grant is the `parent` case, not this one); each listed type
  must itself be team-scoped. The owning team of the new object is still resolved
  from `teamIdParam` / membership.

```typescript
// catalog-common: createGroup / createEnvironment declare the sibling gate.
instanceAccess: {
  by: "create",
  teamIdParam: "teamId",
  idField: "id",
  alsoAcceptCreatorOf: [catalogResourceTypes.system],
}
```

Prefer the contract-derived frontend gates - the gate-fused client hooks
(`useGatedMutation` / `useGatedQuery`), `useProcedureAccess`, `useSurfaceAccess`,
and `useResourceAccess` for per-row arrays (see
[Frontend access gating](/checkstack/developer-guide/frontend/access-gating/)) -
over calling these procedures directly.

#### S2S procedures (`userType: "service"`)

Called by the auth middleware `implementContract` applies (and create handlers) to enforce access. They
take the caller's role-based verdict as `hasGlobalAccess` / `hasGlobalManage`
and resolve it against the object's tuples.

##### `check`
Decide access to a single object.

```typescript
// Input
{
  userId: string;
  userType: "user" | "application";
  objectType: string;
  objectId: string;
  action: "read" | "manage";
  hasGlobalAccess: boolean;
}

// Returns
{ hasAccess: boolean }
```

##### `listAccessibleObjectIds`
Filter candidate ids of a type to those the caller may access (one query, not an
N-way fanout).

```typescript
// Input
{
  userId: string;
  userType: "user" | "application";
  objectType: string;
  objectIds: string[];
  action: "read" | "manage";
  hasGlobalAccess: boolean;
}

// Returns
string[]  // the accessible subset of objectIds
```

##### `hasAnyTypeGrant`
Does the caller hold ANY grant of the required level on a concrete object of
this type? Lets a list/record post-filter return a meaningful `403` to a
categorically-unauthorized caller instead of a silently-empty `200`.

```typescript
// Input
{
  userId: string;
  userType: "user" | "application";
  objectType: string;
  action: "read" | "manage";
}

// Returns
{ hasGrant: boolean }
```

##### `authorizeCreate`
Decide whether a caller may create an object of `objectType`, and which team
owns it. Resolves the create matrix (global manage, a team `creator` grant, or
an already-authorized parent create) and returns the owning team plus the new
object's default privacy. Yields `400 OWNER_TEAM_REQUIRED` when a member has
more than one eligible team, or `403` when unauthorized.

```typescript
// Input
{
  userId: string;
  userType: "user" | "application";
  objectType: string;
  requestedTeamId?: string;
  hasGlobalManage: boolean;
  alreadyAuthorized?: boolean;  // skip the per-type creator check (parent-authorized)
}

// Returns
{ ownerTeamId: string | null; isPrivate: boolean }
```

##### `setOwner`
Record ownership of a freshly-created object: the team gets `owner`, and
(unless `isPrivate`) the object stays globally readable.

```typescript
// Input
{ objectType: string; objectId: string; teamId: string; isPrivate?: boolean }
```

##### `deleteObjectRelations`
Drop every tuple for a deleted object.

```typescript
// Input
{ objectType: string; objectId: string }
```

You normally do not call it. A delete procedure declares what it deletes in its
contract and the RPC middleware releases the grants after the handler succeeds,
for every caller (users, applications and other plugins) and for bulk deletes:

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

A test in `instance-access-contract-conformance.test.ts` fails when a delete
procedure of a team-scoped type forgets the declaration.

##### Orphan grant sweep
Deletes that never pass through an RPC (a cascade, a GitOps reconcile, data
from an older release) can leave grants on objects that no longer exist. The
auth plugin sweeps them at boot and every six hours, under an advisory lock so
one pod runs it. The sweep is deliberately cautious: it only checks object types
that have a registered resource resolver, asks the owning plugin (in pages, one
`resolve` call per page) which ids it still knows, deletes only the ids it
did not return, never touches type-level `*` grants, skips tuples younger than
ten minutes, and skips a type whose resolver throws. A second run finds nothing.
The team page shows a grant it cannot resolve as "Deleted <type>" with a remove
button, never as a raw id (`resolveResourceNames` returns the unknown ids in
`missing`).

## Resource-Level Access Control

### How It Works

The RLAC system uses metadata on RPC procedures to declare how each one is scoped. A procedure names the access rule it needs (`access`) and exactly one `instanceAccess` mode that says how the endpoint identifies its resource(s):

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

Resource types are derived from the access rule's `resource` and prefixed with the plugin id by the middleware, so `defineResource({ plugin: pluginMetadata, id: "system", ... })` in the catalog plugin scopes `catalog.system`. See the `rlac` rules in the repository for the keying rule and the full checklist.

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
the parent (e.g. associating a health check to a system). This is a single-hop,
fixed delegation - there is no recursive resource hierarchy.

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
> Both are enforced by the conformance test in
> `core/backend/src/plugin-manager/instance-access-contract-conformance.test.ts`.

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
> `per-check-visibility.guard.test.ts` fails when a new per-system procedure
> names checks without that filter.

A read whose parent id is OPTIONAL (a cross-cutting feed such as health check
`getHistory` / `getRunStats`) fits no mode: `parent` cannot scope a call
without the id, and `{ by: "global" }` refuses every team-grant holder. Enforce
it in the handler instead: with the id, decide like `parent`; without it, deny
a caller with neither the rule nor any grant, and filter rows in SQL before
`LIMIT` / `OFFSET`. Keep the decision a pure function with a test per
principal (`decideStatusRunScope` in `status-run-scope.ts`) and document it
with an `accessNote`.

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
`{ authorizedIds, deniedIds }`. It fails CLOSED - an S2S error yields an empty
authorized subset - and a team-scoped caller is never rejected up front; they
simply receive only their granted ids.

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
     exactly one eligible team, or must be chosen via `requestedTeamId` (otherwise a `400
     OWNER_TEAM_REQUIRED` is returned); no eligible team yields `403`. The call returns
     `{ ownerTeamId, isPrivate }`.
2. **Writes ownership** after the handler succeeds: the resolved team gets the `owner` relation for the
   created id via `auth.setOwner`, and (unless `isPrivate`) the object stays globally readable. The new
   resource is **team-managed but globally readable by default** - the owning team can change it, while
   anyone with the global read rule (e.g. anonymous on a public status page) can still see it. Privacy is
   an explicit opt-in (write the private marker via `setObjectPublic({ isPublic: false })`) set later via
   the "Who can change this" editor.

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
gated on **manage access to that parent** instead of a per-type create-capability grant. Declare a
`parent` on the create config:

```typescript
createIncident: proc({
  userType: "authenticated",
  access: [incidentAccess.incident.manage],
  instanceAccess: {
    by: "create",
    teamIdParam: "teamId",
    idField: "id",
    // Anyone who can MANAGE the referenced system(s) may create one for them.
    parent: { type: catalogResourceTypes.system, idParam: "systemIds" },
  },
  // ... docs, ai
})
  .input(CreateIncidentInputSchema) // includes systemIds + optional teamId
  .output(IncidentWithSystemsSchema),
```

When `parent` is set, the middleware authorizes the create if the caller can manage **all** referenced
parent ids (`idParam` may resolve to a single id or an array), independent of any create-capability
grant. This implements "only those who manage system X may create incidents/maintenances for X", while
the result stays globally readable.

Because a parent-gated create needs no per-type grant, its type does **not** appear in the **Resource
creation** toggles (`getResourceKinds` marks it non-create-capable). Grant creation for these types by
giving the team **manage** access to the parent (e.g. the system), not a create toggle. A type that has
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

### Relations

| Relation | Grants | Notes |
|----------|--------|-------|
| `viewer` | read | |
| `editor` | read + manage | implies `viewer` |
| `owner` | read + manage | implies `editor`; at most one owning team per object |
| `creator` | create resources of a type | lives on the type-level object `{type}:*` |
| `private` marker (`public:*`) | closes the global RBAC path | its presence = private; its absence (the default) = globally readable |

### Access Resolution Logic

`check`/`listAccessibleObjectIds` resolve access over the relation tuples of an
object (the decision is the pure `evaluateAccess` in
`auth-backend/src/relation-tuple-store.ts`):

1. Gather the object's tuples. Take the **team grants** (subject = team, relation
   ∈ viewer/editor/owner) and whether the **private marker** is present.
2. **Private marker present** → the global path is closed: allow iff the caller
   is in a team holding a relation that satisfies the action (no team grants
   denies everyone, the fail-closed invariant).
3. **Not private, no team grants** → default-open: return the caller's global
   RBAC verdict (`hasGlobalAccess`). (Most objects have no tuples and behave as
   before.)
4. **Not private, team grants present, `hasGlobalAccess`** → allow (the global
   path is open).
5. Otherwise **team grants only**: allow iff the caller is in a team holding a
   relation that satisfies the action (read → viewer|editor|owner; manage →
   editor|owner).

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

The per-type set of private ids is cached on the shared platform cache under the
`auth` scope (key `private-object-ids:<objectType>`). `auth-backend`'s
`listPrivateObjectIds` S2S handler is its only writer; `setObjectPublic`, a
private `setOwner`, and `deleteObjectRelations` invalidate it, with a 60s TTL as
a safety net. The lookup fails closed: if privacy cannot be determined, an
anonymous caller sees none of the objects.

```typescript
// Pseudocode (see evaluateAccess for the real, tested implementation)
function check(userTeamIds, tuples, action, hasGlobalAccess) {
  const teamGrants = tuples.filter(t => t.subjectType === "team" &&
    ["viewer", "editor", "owner"].includes(t.relation));
  const isPrivate = tuples.some(t => t.subjectType === "public" && t.relation === "private");
  const need = action === "manage" ? ["editor", "owner"] : ["viewer", "editor", "owner"];
  const hasTeamGrant = () =>
    teamGrants.some(t => userTeamIds.includes(t.subjectId) && need.includes(t.relation));

  if (isPrivate) return hasTeamGrant();          // global path closed: team grants only
  if (teamGrants.length === 0) return hasGlobalAccess; // default-open
  if (hasGlobalAccess) return true;              // global path open
  return hasTeamGrant();
}
```

> [!WARNING]
> **`teamOnly` is enforced per `(resourceType, resourceId)`, on its OWN
> endpoints only.** `teamOnly` privacy applies wherever the middleware checks a
> resource against *its own* grants - i.e. an `instanceAccess` keyed to that
> resource type (`id`/`listFilter`/`record` resolving to the resource's own
> id). It does **not** propagate to endpoints that gate a resource through a
> *different* parent type.
>
> Concretely: a system's sub-resources (health-check history, contacts, links)
> are read-gated on `catalog.system` (`by: "id"`, `idParam: "systemId"`), so they inherit
> the *system's* `teamOnly`, not their own. Marking the sub-resource's own type
> `teamOnly` has no effect on those parent-scoped reads. To make a sub-resource
> private, either (a) mark its **parent system** `teamOnly` (the parent-scoped
> read then locks down), or (b) give the sub-resource an `instanceAccess` keyed
> to its own type so the middleware consults its own `teamOnly`. This is a
> deliberate consequence of "read access flows through whichever resource the
> endpoint identifies" - there is no global join from a child back to every
> ancestor's privacy flag.

## Integration Guide

### Enabling RLAC for a Plugin

#### Step 1: Declare the access rule and the instance mode

Name the access rule's `resource` the same noun you use for the resource type, then give every procedure on that type exactly one `instanceAccess` mode:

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

#### Step 2: Filter the list in SQL

`listFilter` does not filter your output. Read the scope and apply it before `LIMIT`; a handler that forgets gets a 500, never an unfiltered list:

```ts
listItems: os.listItems.handler(async ({ input, context }) => {
  const scope = readScopeOf({ context });
  const where = readScopeSql({ scope, column: items.id });
  // use `where` in BOTH the page query and the count
}),
```

#### Step 3: Add TeamAccessEditor to Frontend

```typescript
// In your editor component
import { TeamAccessEditor } from "@checkstack/auth-frontend";

export const ItemEditor = ({ item }) => {
  return (
    <Dialog>
      {/* ... form fields ... */}
      
      {/* Only show for existing items */}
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

### Frontend Dependencies

Add `@checkstack/auth-frontend` to your frontend package:

```json
{
  "dependencies": {
    "@checkstack/auth-frontend": "workspace:*"
  }
}
```

#### Step 4: Provide a resource resolver (for the Teams page)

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

> [!NOTE]
> The registry is an in-process singleton; checkstack is a modular monolith, so
> every pod loads all plugins and builds an identical registry - a lookup is
> deterministic on every pod. The registration derives the `resourceType` from
> the resource definition, so the key always matches the one the frontend
> `TeamAccessEditor` writes. Resolver errors degrade to "show the raw id", never a 5xx.

## Access Rules

The teams system defines these access rules:

| Access Rule ID | Description | Default |
|---------------|-------------|---------|
| `auth.teams.read` | View teams and membership | ✓ |
| `auth.teams.manage` | Create, update, delete teams and manage membership | |

## Best Practices

### Naming resource types

Declare the resource once with `defineResource` and use its `type` everywhere, in the backend and in the frontend. The stored grants, the RPC middleware and the UI then agree by construction, and you never type a qualified id:

```tsx
// myplugin-common: the plugin id is added for you, the type is "myplugin.item"
export const itemResource = defineResource({
  plugin: pluginMetadata,
  id: "item",
  label: "Item",
  labelPlural: "Items",
  levels: {
    read: { description: "View items" },
    manage: { description: "Create, change and delete items" },
  },
});

// myplugin-frontend
<TeamAccessEditor resourceType={itemResource.type} resourceId={itemId} />
```

Types of other plugins come from their `*-common` package, such as `catalogResourceTypes.system` (`catalog.system`), `healthCheckResourceTypes.configuration` (`healthcheck.healthcheck`), `incidentResourceTypes.incident` (`incident.incident`) or `maintenanceResourceTypes.maintenance` (`maintenance.maintenance`).

### Cascade Deletion

When a team is deleted, all of its `relation_tuple` rows are cleared explicitly in the delete handler (the tuple table has no FK because `subject_id` is polymorphic), removing both its resource grants and its create-capability tuples.

### Testing access control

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

See [Backend test utilities](/checkstack/developer-guide/testing/backend-utilities/) for the other principals.

## Troubleshooting

### "Access denied" for resources without grants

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
2. User has `auth.teams.manage` access to assign access
3. The frontend passes the resource's own `type` (see [Naming resource types](#naming-resource-types))
