# RLAC: keep frontend gating in lock-step with backend authorization

The platform authorizes writes with **RBAC** (global access rules from roles) OR
**ReBAC** (per-resource team grants in the `relation_tuple` store). The backend
is the security boundary: a forgotten frontend gate can never grant access. But a
forgotten or mismatched frontend gate IS a real bug of a different kind - a
team-scoped user (a team grant, no global rule) either never sees a surface they
are authorized to use, or sees a picker offering resources every submit will
reject. This rule exists so that class of drift cannot ship.

Two CI guards enforce most of this; the rest is convention:

- `bun run check:manage-capabilities` (frontend ↔ backend): every management
  route or settings gate on a team-scopable `manage` rule must cover that
  type's team capability (use a `{ procedure }` gate). See `scripts/check-manage-capabilities.ts`.
- `core/backend/src/plugin-manager/instance-access-contract-conformance.test.ts`
  (backend): every contract is boot-valid and every `parent`/`parentRecord`/`create.parent`
  resourceType is a type some contract actually team-scopes.
- `validateContractInstanceAccess` (boot): each proc declares exactly one
  instanceAccess mode and its input paths exist.

## The one keying rule everything hinges on

A resource type's team grants are keyed on
`qualifyResourceType(pluginId, rule.resource)` - derived from the **access rule's
`resource`**, NOT from a separate name. `defineResource` makes that agreement
structural: the rules and the branded `ResourceType` (`resource.type`) both come
from the ONE noun you pass, so the frontend constant and the backend grant key
cannot differ. `resourceResolverRegistry` only accepts that branded type.

> [!CAUTION]
> `defineResource({ plugin: meta, id: "healthcheck", ... })` keys grants on
> `healthcheck.healthcheck`, NOT `healthcheck.configuration`. Health-check
> team-scoping was invisible for exactly this reason when the rule noun and the
> type constant were two separate strings. Name the noun the clean thing the
> user manages and use `resource.type` everywhere.

```ts
// *-common/access.ts
export const fooResource = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View widgets" },
    // operate: { description: "Run widgets" },   // optional middle level
    manage: { description: "Edit widgets" },
  },
});
export const fooAccess = { widget: fooResource.rules };        // for proc({ access })
export const fooResourceTypes = { widget: fooResource.type };  // for capability gates
// A rule that guards no team-scopable object (a settings page, an admin
// surface) is a standalone rule:
export const fooSettingsRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "settings",
  level: "manage",
  description: "Change foo settings",
});
```

```ts
// *-backend/index.ts: rules, resolver and inheritance registered together.
register(env) {
  const registration = env.registerResource({
    resource: fooResource,
    inherits: { parent: catalogSystemResource, kind: "operational" },
  });
  // Rules a procedure uses register with its router (`rpc.registerRouter`);
  // `registerAccessRules` is only for rules no procedure carries.
  env.registerInit({
    deps: { /* ... */ },
    init: async ({ database }) => {
      registration.provide({
        resolver: { resolve, search },             // read rule id is derived
        links: { parentsOf, childrenOf },          // required when `inherits` is set
      });
      // after a link write: registration.linksChanged()
    },
  });
}
```

Rule ids, resource type strings and capability ids are persisted (roles,
`relation_tuple` grants). Never change a noun or plugin id without a forward-only
data migration; `scripts/access-registry.test.ts` guards the set. Declare
capabilities for a resource's rules yourself, or none: `registerResource`
derives `<noun>View/Operate/Manage` capabilities only when none claims the
resource, and fails boot on a partial claim.

## Backend: pick the instanceAccess mode deliberately

`instanceAccess` is a discriminated union on `by`: ONE variant per mode, so a
procedure cannot name two. It is required by TYPE for every procedure whose rule
comes from `defineResource` (no mode = compile error); `{ by: "global" }` is the
explicit "not team-scoped" marker. Resource types are the branded `ResourceType`
(`fooResource.type`, `catalogResourceTypes.system`); a platform package that
cannot import the owning `*-common` uses `foreignResourceType({ qualified })`.

- `{ by: "id", idParam: "id" }` - authorize against the caller's grant on THIS
  resource id.
- `{ by: "listFilter" }` - a list/search over the rule's own type. The middleware
  resolves the caller's `ReadScope`; the handler MUST read it with
  `readScopeOf({ context })` and apply it in the query (`readScopeSql`), so the
  filter runs BEFORE limit/offset and `total` counts only readable rows. Exactly
  one access rule. A caller with neither the global rule nor any grant gets a
  categorical 403. There is no post-filter mode: a post-filter cannot paginate.
- `{ by: "record", key }` - a record keyed by the rule's OWN resource ids
  (e.g. incident updates keyed by incident id). Output cannot be paginated.
- `{ by: "create", teamIdParam?, idField?, parent?, alsoAcceptCreatorOf? }` - a
  create-capability grant (or a parent gate) authorizes creation; the owning-team
  grant is written for the new id.
  - `parent: { type, idParam }` - also authorize by MANAGE on a parent INSTANCE
    named in the payload (e.g. an incident "for" a system).
  - `alsoAcceptCreatorOf: [type, ...]` - also authorize by a `creator`
    (create-capability) grant on a SIBLING TYPE, no instance needed. Type-scoped,
    strictly the `creator` grant (an instance editor/owner grant does NOT count -
    that is what `parent` is for). Use for sibling self-service, e.g. a
    `catalog.system` creator may also create `catalog.group` / `catalog.environment`.
    Each listed type must itself be team-scoped (the conformance test enforces
    this). The owning team is still resolved from `teamIdParam`/membership.
- `{ by: "parent", type, action?, idParam }` - authorize by access on a PARENT
  instance (e.g. an incident "for" a `catalog.system`). The parent type must
  itself be team-scoped.
- `{ by: "parentRecord", type, action?, key }` - the same for a record keyed by
  PARENT ids.
  > [!CAUTION]
  > The keys must be of the type the grants are checked on. A bulk read keyed by
  > SYSTEM ids (`getBulkSystemHealthStatus`, `getBulkRunStats`, ...) is
  > `parentRecord` on `catalog.system`; `record` there would check system ids
  > against the rule's own type (`healthcheck.healthcheck.status`), which nobody
  > can hold a grant on, and hide every row from team-scoped callers.
- `{ by: "global" }` - the deliberate "this endpoint is NOT team-scoped" marker.
  **Do NOT use it for a utility/catalog endpoint that a team-scoped manager
  needs** (see `type`): `global` is enforced ONLY against the caller's global
  rules, so a team-scoped manager with no global rule gets a 403 even though they
  can manage the actual resource. This is a real, easy-to-miss bug (the
  healthcheck editor's `getStrategies`/`getCollectors` were gated this way): the
  `check:manage-capabilities` guard only covers routes/nav, not the procedures a
  page calls. So NO gate flags it - pick the mode by hand.
- `{ by: "type", action? }` - a no-instance utility/catalog endpoint (list the
  strategy/collector types, an editor helper, a sandboxed script test) that has
  nothing to scope on but IS reached by a team-scoped manager. Authorizes when
  the caller holds the global rule OR ANY team grant of the rule's resource type
  - a `viewer`/`responder`/`editor`/`owner` grant on any instance, OR a `creator`
  (create-capability) grant so a team member who may CREATE the type can open its
  authoring UI before owning an instance. This is the correct fix whenever you
  are tempted to reach for `global` on an endpoint a team manager needs.
  `action` defaults to the access rule's own level.
- `{ by: "object", typeParam, idParam, action? }` - the resource type is itself an
  input (generic relation endpoints).
- `{ by: "bulk", idsParam }` - a bulk WRITE (mass delete / mass resolve) over an
  id ARRAY. PRE-handler, the middleware partitions `input[idsParam]` into the
  caller's manageable subset and the denied remainder and exposes both on
  `context.bulkAccess[idsParam]` as `{ authorizedIds, deniedIds }`. The handler
  MUST mutate only `authorizedIds` and report `deniedIds` as forbidden, returning
  a per-id result. This is the ONLY correct mode for a bulk write: `id` throws on
  the first unauthorized id, `record` post-filters AFTER the mutation (fail-open),
  and `global` excludes team-scoped users.

`docs` and `ai` are required by TYPE on every `user` / `public` / `authenticated`
procedure (service procedures may not carry `ai`). Rules used by a contract are
registered when the router is (`rpc.registerRouter`); call
`env.registerAccessRules` only for rules no procedure uses. A
rule's id is `rule.qualifiedId` (`plugin.resource.level`).

A parent-gated create (`create.parent`) MUST resolve an owning team, or a
team-scoped creator makes an object they cannot later edit (a type registered
with `inherits` needs none: the role on the system reaches it). `authorizeCreate`
handles this; the frontend `TeamOwnershipPicker` marks the team required when the
caller lacks the global rule.

## Frontend reads: gated by their procedure, never a false all-clear

**Components must always differentiate between no items and failed to load;
reads are gated by their procedure.**

- Every read is `client.<proc>.useGatedQuery(...)` (or `useGatedCustomQuery` /
  `useGatedQueries` / `useGatedInfiniteQuery` / `useAllPagesQuery`). It returns
  a `GatedRead` (`denied | loading | idle | error | ready`); `data` exists only
  on `ready`. Plain `useQuery` does not exist on a plugin client.
- `denied` renders nothing, `error` renders an error state (`QueryBoundary` /
  `QueryErrorState`), and only a READY empty result renders the empty state,
  worded by the read's `scope` ("No X you can see" when filtered).
- A slot contribution declares the procedures it reads (`reads` /
  `optionalReads`, spreading a shared component's exported read list); hosts
  drop a filler the caller cannot read.
- Guards: `scripts/no-false-all-clear.test.ts`, `scripts/gated-query-usage.test.ts`,
  `scripts/slot-reads.test.ts`, `scripts/procedure-access-parity.test.ts`. The
  real access API and the test personas share ONE evaluator
  (`planProcedureAccess` / `decideProcedureAccess`).

Docs: `docs/src/content/docs/developer-guide/frontend/list-states.md`
("Query error vs empty") and `access-gating.md`.

## Frontend: one Gate per surface, derived from the contract

A route, a sidebar entry, a settings section and a palette entry are all gated by
ONE serializable `Gate` (`@checkstack/common`), evaluated by ONE evaluator
(`evaluateGate`) against the caller's facts (`useGatePrincipal()`), so the route
guard and the menu entry cannot disagree.

```ts
type Gate =
  | { procedure: ProcedureWithMeta }   // rule + team capability from the contract
  | { anyRule: AccessRule[] }          // a global rule only (no team scoping)
  | { signedIn: true } | { inAnyTeam: true } | { managesAnyTeam: true }
  | { public: true }
  | { all: Gate[] } | { any: Gate[] };
```

- **Management route / page / section:** gate on the contract procedure that
  WRITES, e.g. `{ procedure: fooContract.createFoo }`. It derives the manage rule,
  the resource type and any `create.parent` / `alsoAcceptCreatorOf` types from the
  procedure's `instanceAccess`, so a team-scoped user (a team grant, no global
  rule) is let in and the gate can never drift from the call it guards. A
  global-only procedure (`by: "global"`) gives no team access.
- **Plain global rule:** `{ anyRule: [fooAccess.widget.read] }`. Use it only when
  the resource is NOT team-scoped; `check:manage-capabilities` flags an
  `anyRule` on a manage rule of a team-scopable type.
- Gates have no negation, so a gate already satisfied by partially loaded facts
  is final (`useGateAccess` relies on it); combine alternatives with `any`.
- Button and page gating inside a surface stays on the contract-derived verdict:
  `client.createFoo.useGatedMutation(...)` / `updateFoo.useGatedMutation({
  gateInput: { id } })` (the mutation cannot hand back `mutate` without the
  `{ allowed, accessLoading }` verdict), `accessApi.useProcedureAccess(proc)` for
  a standalone verdict, `accessApi.useGateAccess(gate)` for an arbitrary gate,
  `useSurfaceAccess` / `useCanAccessType` for the coarse "can reach this
  surface" gate, and `PageLayout`'s `allowed` prop. Pages consume the verdict
  compoundly (a `useEffect` dependency, a ternary between two empty states), so
  there is deliberately no gate-component sugar.
- Per-row actions and remove chips: `useResourceAccess(...).canAccess(id)`.
- Resource pickers (Affected Systems, SLO target, dependency source, ...): use
  `ScopedResourcePicker` from `@checkstack/auth-frontend` (`resourceType`,
  `action`), which searches and filters on the server. A surface that already
  holds the items filters them with `useManageableResources({ items, getId,
  accessRule, objectType, keepIds?, allowAllOverride? })`; it returns `{ manageable, ... }`, the exact list to offer.
  `keepIds` keeps an existing selection visible; `allowAllOverride` is for a
  HIGHER rule that authorizes any instance.
- Settings: a section's `gate` follows the same rules; the page gate is the union
  of its sections (`settingsPageGate`), so the page opens when any section does.
- Cases a gate cannot express (a function predicate) do not exist: model them as
  `any` / `all` of the leaves above.

`bun run check:manage-capabilities` is a type-and-registry assertion over these
gates: it resolves every route and settings gate, collects the `{ procedure }`
and `{ anyRule }` leaves, and fails when a leaf gates a manage rule of a resource
type the backend team-scopes without covering that type (`auditGateCapabilities`)
or when a "change" level gate is not satisfiable by a team capability
(`auditChangeLevelGate`). Behaviour is pinned by
`scripts/gate-visibility-matrix.test.ts` (every route and section gate against
recorded per-caller verdicts: guest, rule holder, member, manager, team grant,
admin).

## Authz a mode can't express: behavioral tests are the drift guard

Prefer a declarative `instanceAccess` mode ALWAYS - a mode is drift-free because
the contract declaration IS the enforcement, and it self-documents in the API
docs (`buildAuthorizationSpec`). But some authorization is irreducibly imperative
and no mode can express it: a compound OR across resource types, a graded verdict
(role vs. plain read), a DB-derived id set, or ids buried in polymorphic nested
config. Those stay ENFORCED IN THE HANDLER. For them, two hard rules:

1. **The drift guard is a BEHAVIORAL TEST, not a comment.** Extract the decision
   into a PURE function and test its allow/deny (and any graded) outcome for each
   principal kind: a global-rule holder, a team-grant holder, neither, and a
   service. Change the handler's authz and the test breaks. That test - not any
   prose - is the guarantee. Handler-enforced authz WITHOUT such a test is a
   review blocker. (Examples already in-tree: `resolveAssignmentRowScope` +
   `assignment-access.test.ts`, `resolveHistoryScope` + `history-access.test.ts`,
   `resolve*Role` + `read-visibility.test.ts`, `assertAddedSystemsReadable` +
   `system-links-auth.test.ts`.)

2. **Surface it in the API docs with `accessNote`.** Add
   `accessNote: { summary: "..." }` to the proc `meta`; `buildAuthorizationSpec`
   renders it as an explicitly *handler-enforced* addendum so the endpoint stops
   understating its rule. The note is DOCUMENTATION, not a guarantee - it can go
   stale on its own, so its claims MUST be exactly what the behavioral tests
   (rule 1) pin. Use `accessNote` ONLY for handler-enforced authz; a declared
   mode documents itself and must NOT carry a note.

A pure business rule (GitOps lock), a config/IO read (TLS material), an
AI-projection filter, or the auth ReBAC ENGINE itself is not resource
authorization - it needs neither a mode nor an `accessNote`.

## Adding a new team-scoped resource - checklist

1. `*-common/access.ts`: `defineResource({ plugin, id: "<noun>", label,
   labelPlural, levels })`; export its `.rules` (for contracts) and `.type` (for gates).
2. `*-common/rpc-contract.ts`: give each write proc the right instanceAccess mode.
3. `*-frontend`: a `{ procedure }` gate on the route and settings sections;
   capability hooks on buttons/rows; filter every picker.
4. `env.registerResource({ resource, inherits? })` in the backend, then
   `registration.provide({ resolver, links? })` in `init`, so Teams can render
   grant names.
5. Run `bun run check:manage-capabilities` and the backend conformance test.

If a management surface is intentionally GLOBAL-only (no team grants), declare
`{ by: "global" }` (backend) and gate with `{ anyRule }` (frontend) - the
guards only fire for types the backend actually team-scopes.
