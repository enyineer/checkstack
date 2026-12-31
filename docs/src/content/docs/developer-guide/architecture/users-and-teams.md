---
title: "Users & Teams"
description: How users, roles and teams decide access, the kinds of principal a handler can meet, and the service procedures your plugin calls to respect team grants.
---


Checkstack's access model is a small, three-axis composition:

- **Identity** - *who* is making the request (`RealUser`, `ApplicationUser`,
  or `ServiceUser`).
- **Roles** - coarse permission bundles built from access rules. A user can
  hold any number of roles; permissions union.
- **Teams** - resource-scoped grants. Membership in a team grants access to
  the specific resources the team owns, regardless of role.

The model lives entirely in `@checkstack/auth-backend`, with contracts in
[`@checkstack/auth-common`](https://github.com/enyineer/checkstack/blob/main/core/auth-common/src/rpc-contract.ts)
and the admin UI in
[`@checkstack/auth-frontend`](https://github.com/enyineer/checkstack/tree/main/core/auth-frontend).

## Identity: the three user types

All three types share a discriminated `AuthUser` union, defined in
[`core/backend-api/src/types.ts`](https://github.com/enyineer/checkstack/blob/main/core/backend-api/src/types.ts):

| Type             | Discriminator        | Carries roles / teams | Where it comes from                                                                  |
| ---------------- | -------------------- | --------------------- | ------------------------------------------------------------------------------------ |
| `RealUser`       | `type: "user"`       | Yes                   | Human login through any enabled `AuthStrategy` (credential, OIDC, etc.).             |
| `ApplicationUser`| `type: "application"`| Yes                   | API-key authentication for external machine clients. Configured under "Applications".|
| `ServiceUser`    | `type: "service"`    | No                    | Plugin-to-plugin (S2S) calls inside the platform. Trusted implicitly.                |

`ServiceUser` is the escape hatch for backend code: it bypasses role and team
checks entirely. Plugins authenticate as `ServiceUser` when calling another
plugin's S2S endpoints. Never expose a `ServiceUser` identity to anything
that crosses the trust boundary.

`RealUser` and `ApplicationUser` are functionally similar - both carry an
`accessRules` array, a `roles` array, and a `teamIds` array. The split exists
so admin UI surfaces can treat them separately (different lifecycle, different
listing tabs) and so policies that should only apply to humans (e.g.
"administrators only", "MFA required") can discriminate on `type`.

## Roles: access-rule bundles

A role is a named set of access rules. Access rules are flat string keys
plugins register at startup (e.g. `auth.users.manage`, `catalog.system.read`).
The wildcard `"*"` grants everything and is reserved for the built-in
administrator role.

Roles are managed under the **Roles** tab in the admin UI
([`RolesTab.tsx`](https://github.com/enyineer/checkstack/blob/main/core/auth-frontend/src/components/RolesTab.tsx)):

- **System roles** (`isSystem: true`) cannot be deleted.
- **Anonymous-only roles** (`isAssignable: false`) are filtered out of the
  role assignment UI so admins cannot accidentally assign them to a person.

Users are assigned roles in two places:

1. **At creation** - the user-creation dialog
   ([`CreateUserDialog.tsx`](https://github.com/enyineer/checkstack/blob/main/core/auth-frontend/src/components/CreateUserDialog.tsx))
   surfaces a multi-select so admins can pick roles atomically with the
   create call. After `createCredentialUser` succeeds, the UI immediately
   calls `updateUserRoles` with the selected role IDs.
2. **Per row, post-create** - checkboxes in
   [`UsersTab.tsx`](https://github.com/enyineer/checkstack/blob/main/core/auth-frontend/src/components/UsersTab.tsx)
   toggle role assignment via `updateUserRoles`.

A user cannot modify their own role assignments - the UI disables their own
checkboxes and the backend enforces the same rule, preventing accidental
self-lockout or self-elevation.

## Teams: relation-tuple grants

Roles answer "what *kinds* of things may you do?". Teams answer "*which
resources* may you do them to?". The whole resource-access layer is a single
**relation-tuple store** (`relation_tuple`). Each row means
"`<subject>` has `<relation>` on `<object>`", where the object is
`{objectType}:{objectId}` (the qualified resource type plus the resource id, or
`*` for a type-level grant). A team holds:

- A set of member user / application IDs.
- `viewer` (read), `editor` (read + manage), or `owner` on a concrete object
  `{objectType}:{objectId}`. The implication is `owner` ⊃ `editor` ⊃ `viewer`,
  and at most one team owns an object.
- `creator` on the type-level object `{objectType}:*` - the authority to
  *create* resources of that type (distinct from membership; an admin grants it
  explicitly).

Privacy is a marker tuple, not a column. The special `public:*` subject with a
`private` relation, when present, closes the global RBAC path for that object
(team grants only); its absence (the default) keeps the object globally
readable. So a user has access to a resource when either of the following is
true:

1. The object is not private, and they hold a role that includes the relevant
   *global* access rule (e.g. `catalog.system.read` or `*`). A team grant on the
   object does not change this: only **private** closes the global path.
2. They are a member of a team whose relation on the object satisfies the
   action: `viewer` reads, `responder` reads and operates, `editor` also manages,
   `owner` also shares. A role on a system also applies to the objects that
   inherit from it (incidents, health checks, ...).

Anonymous visitors hold no team grants, so they only ever take path 1: a
private object is never visible to them, even when the `anonymous` role holds
the global read rule.

The pure decision is `evaluateAccess` in
[`team-access.ts`](https://github.com/enyineer/checkstack/blob/main/core/common/src/team-access.ts).
Team management lives in
[`TeamsTab.tsx`](https://github.com/enyineer/checkstack/blob/main/core/auth-frontend/src/components/TeamsTab.tsx).

## S2S endpoints for resource access

Other plugins must not reimplement the relation-tuple logic. The auth backend
exposes a set of S2S procedures (`userType: "service"`) for it, declared in
[`core/auth-common/src/rpc-contract.ts`](https://github.com/enyineer/checkstack/blob/main/core/auth-common/src/rpc-contract.ts).
The full input/output shapes live in the
[Teams backend contract page](/checkstack/developer-guide/backend/teams/); this
section is the architectural map.

### Read checks

- **`check`** - decide access to a single object. Input is `{ userId, userType,
  objectType, objectId, action, hasGlobalAccess }`; output is
  `{ hasAccess: boolean }`. Call it on the **fast path** of an individual
  resource check (e.g. handling `getSystem(id)`). `hasGlobalAccess` is the
  caller's *role-based* verdict; the backend resolves it against the object's
  tuples via `evaluateAccess`.
- **`listAccessibleObjectIds`** - filter a collection. Input takes `objectIds:
  string[]`; output is the accessible subset. Use it on **list paths** so the
  backend resolves all candidates in one query rather than an N-way fanout.
- **`hasAnyTypeGrant`** - does the caller hold ANY grant of the required level
  on a concrete object of this type? List/record post-filters use it to return
  a meaningful `403` to a categorically-unauthorized caller instead of a
  silently-empty `200`.

### Create path

- **`authorizeCreate`** - decide whether a caller may create an object of
  `objectType` and which team should own it. It resolves the create matrix
  (global manage, team `creator` grant, or a parent-authorized create) and
  returns `{ ownerTeamId, isPrivate }`, or a `400 OWNER_TEAM_REQUIRED` /
  `403` when ownership is ambiguous or unauthorized.
- **`setOwner`** - record ownership after the row is persisted: the resolved
  team gets the `owner` relation, plus (unless `isPrivate`) the object stays
  globally readable.
- **`keepChildrenPrivate`** - call it before deleting an object others are
  attached to (a system): what is private only through it becomes private itself
  and stays reachable for its teams. Do not delete when it fails.
- **`deleteObjectRelations`** - drop every tuple for a deleted object, so its
  grants do not outlive it. Declare `deletes` on the delete procedure and the
  platform does this for you; call it only for a delete outside a procedure.

### When NOT to use them

- For `ServiceUser` callers - service identity bypasses team and role checks.
- For pure role checks unrelated to specific resources - those are handled by
  the declared `access:` array (enforced by `implementContract`) on each procedure; you do
  not need to call into auth-backend at all.

## What is not recorded or exported

- **Role, team and grant changes** have no audit log. Account links, channel
  identities and team syncs are recorded and readable with
  `auth.getIdentityAuditLog`.
- **Users and teams** have no bulk export. List them with
  `auth.getUsers` and `auth.getTeams`.
