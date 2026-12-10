# Plugin developer DX before 1.0.0

Goal: make it much easier to register plugin functionality before the 1.0.0 API freeze. Breaking changes are fine. **No deprecations:** every old form is refactored or removed, and every caller in the repo is migrated in the same change. 1.0.0 ships with zero `@deprecated` exports and zero `meta.deprecated` procedures.

Source: three read-only audits (backend registration, frontend registration, authoring lifecycle), 2026-12-10. File references are from those audits; re-verify before editing.

## Guiding principles

1. **Declare once, derive the rest.** A resource, a route, a settings page or a procedure is declared in one place; rules, capabilities, gates, resolvers and nav entries are derived from it.
2. **Type errors over boot errors over CI checks.** Anything a `check:*` script or a boot validator enforces today moves into the type system where it can. Checks that remain are cross-plugin only (duplicate paths, sentence case).
3. **Scoped handles.** Every extension point handle is already bound to the calling plugin; nothing takes `pluginMetadata` as a second argument.
4. **The scaffold is the reference.** A freshly scaffolded plugin passes every guard and ships a real test.

## Phase 0: remove what is already deprecated

| Item | Action |
| --- | --- |
| `auth.createRole` / `auth.updateRole` (`meta.deprecated`, use `createCustomRole` / `updateCustomRole`) | Remove from the v1 contract, the SDK and the AI surface; regenerate snapshots. Pre-1.0, so v1 is not yet frozen. |
| `aboutRoutes` re-export in `about-frontend` | Remove; import from `about-common`. |
| `isDefault` on access rules (inert since 1.0) | Remove the field from the type, the scaffold and the docs. |
| `meta.deprecated` mechanism itself | Keep (it is the post-1.0 policy), but add a guard that fails if any procedure is deprecated in a `v1` contract at 1.0.0. |

## Phase 1: backend registration (highest impact)

**B1. `defineResource`: one noun, everything derived.** Replaces `accessPair` + `resourceType` + hand-listed rule arrays + raw resolver strings.

```ts
// *-common/access.ts
export const incident = defineResource(pluginMetadata, "incident", {
  label: "Incident",
  levels: { read: {...}, operate: {...}, manage: {...} },
});
// incident.rules.read, incident.type (branded ResourceType), incident.allRules
```

Backend: `env.registerResource(incident, { resolver, inherits })` registers rules, resolver (read rule derived) and inheritance together. `resourceResolverRegistry` accepts only a branded `ResourceType`. Default capabilities per resource are derived, so a new plugin's rules are reachable without hand-written capabilities. Migrate: every `access.ts`, resolver registration and `auth-frontend` hard-coded type strings.

**B2. Contract metadata as types.**
- `instanceAccess` becomes a discriminated union (`{ by: "id", param } | { by: "list", key } | { by: "create", ... } | { by: "parent", ... } | { by: "bulk", idsParam } | { by: "type" } | "global"`) instead of 8 optional fields. Required when the rule's resource is team-scopable (typed through B1).
- `ai` (or `docs`) is required by type for user/public/authenticated procedures; `check:ai-exposure` / `check:api-docs` presence checks go away.
- `rpc.registerRouter` registers the contract's access rules itself; `registerAccessRules` remains only for rules used outside procedures.
- Rules carry their qualified id (`rule.qualifiedId`), removing `qualifyAccessRuleId(pluginMetadata, rule)` calls.

**B3. One init phase with extension points.** Remove the `register()` vs `init()` holder pattern (`let incidentEntity`, throwing getters). Extension point handles are usable inside `init` (buffered until the owner is up), and `init` can return values that `afterPluginsReady` receives. Migrate every backend `index.ts`.

**B4. Scoped extension handles.** `env.getExtensionPoint(x)` returns a handle bound to the calling plugin; `registerAction(def)`, `registerTrigger(def)`, `registerKind(def)`, `registerTool(def)` take one argument. `registerSearchProvider` becomes an extension point. Subscription specs are declared once (no second RPC registration in `afterPluginsReady`).

**B5. Router ceremony.** `rpc.implement(contract)` returns the builder with correlation and auth middleware already applied, so they cannot be forgotten. Verify what happens today if `autoAuthMiddleware` is omitted.

**B6. Generated AI tools for mutations.** `ai: { effect: "mutate", description, preview }` on the procedure generates the propose tool (dry run + call as the user); hand-written tools remain only for cross-procedure workflows. `coveredBy` strings go away.

**B7. Typed ids and smaller helpers.**
- Brand `ArtifactTypeId`, `EntityKind`, `ToolName`; `produces` / `consumes` / `parentScope.resourceType` take the definition objects.
- `defineHook({ id, payload })` in common, usable on both sides with best-effort emit.
- Entity-driven triggers derived from `defineEntity`.
- GitOps: `proc({ gitops: { kind, idParam } })` enforces the lock; `registerKind` takes the service lazily; kind docs colocated.
- One shared drizzle config / `migrate:generate` instead of a copy per package.

## Phase 2: frontend registration

**F1. Branded extensions.** `FrontendPlugin.extensions` accepts only `createSlotExtension` / `define*` output; `metadata` is required when the slot declares it. Add `defineDashboardWidget`, `defineHeadless`, metadata-only extensions without `component: () => null`. Removes the `as React.ComponentType<unknown>` casts.

**F2. Gates derived from the contract.** `PluginRoute` loses `accessRule`, `manageCapability`, `nav.accessRule`, `nav.manageCapability`; it takes a required `gate: { procedure } | { public: true } | { custom, reason }`, resolved with the existing `resolveProcedureGate`. `check:manage-capabilities` for routes becomes a type plus registry assertion.

**F3. Settings pages from the descriptor.** `settings.pages[]` takes `{ descriptor, load }`; the route (`/settings/<id>`, IA node from the group, label, order, keywords, icon, gate, legacy paths) is synthesized. The hand-written settings `RouteSpec`s and the `settings-group-mismatch` audit are removed.

**F4. Typed references.** `ia.parentRoute` takes a local route key; `emptyState.actionId` takes an extension reference; extension ids auto-prefixed by a plugin-scoped factory; tour anchors via `navAnchor(IaNodes.x)`; one Lucide `icon` name on route/descriptor (no `nav.icon` component plus `iconName`).

**F5. `defineSystemTab`.** Declares query, input, state mapping, body and (derived) read access; replaces the hand-written `useTabState` hooks in every `system-hub.tsx`.

**F6. Plugin shape.** `tour:` field on `createFrontendPlugin` (no `tourChaptersExtension` ids), `apis` optional everywhere, no module-scope registration side effects.

**F7. Slot context stability.** `createSlot` takes a `contextKey` for per-row slots; dev-mode warning on unstable non-primitive context values.

**F8. CI checks as types.** `ia` required on `RouteSpec`; `nav` only with `ia.parent`; `mount` typed from `RESERVED_MOUNTS`; `objectType` typed from resource definitions.

## Phase 3: authoring lifecycle

**A1. Fix broken scaffolding now.** All five per-package `.changeset/initial.md.hbs` templates have collapsed frontmatter (`--- "...": patch --- Initial...`), which `changeset version` rejects; `plugin-metadata.ts.hbs` is reflowed the same way. Delete the per-package changeset templates (changesets reads only the root), write one root changeset, exclude `*.hbs` from formatters, and add a test that renders and parses every template.

**A2. Fix the published `checkstack-scripts` CLI.** `create`, `sync`, `generate` only work inside the monorepo, `generate` points at a missing file, `typecheck` and `lint` are unimplemented. Publish `plugin-pack`, `doctor` and `new`; move monorepo-only commands to root scripts.

**A3. `bun run create` scaffolds a full plugin** (common + backend + frontend) by default, non-interactive flags supported, one template path shared with `create-checkstack-plugin`. The backend template stops listing siblings that were not created.

**A4. Test harness.** `createTestPlugin()` / `callRouter()` in `test-utils-backend` (register/init against fake core services); `createMockRpcContext` moves there; `renderPlugin()` in `test-utils-frontend`; every template ships one real test.

**A5. `checkstack-scripts doctor`.** Runs the existing pure auditors (AI exposure, IA placement, contract docs, manage capabilities, capability registry) against a third-party plugin; `plugin-pack` calls it. Templates set `title`, `meta.ai`, `meta.docs` so a scaffold passes out of the box.

**A6. Plugin id once.** Derive `package.json#checkstack.pluginId` from the code at pack time (or assert equality); fix the docs table.

**A7. `defineFederationRemote()`.** Replaces the 65-line Module Federation config copied into every frontend plugin.

**A8. Dev loop.** `checkstack-dev --as <role>` (synthetic auth that is not all-powerful); embedded Postgres fallback; bundle-mode `plugin-pack` runs typecheck and lint.

**A9 (largest, optional for 1.0).** Single-package plugins (`checkstack.type: "plugin"` with `src/{common,backend,frontend}` entry points).

## Phase 4: docs

In the same changes as the code (architecture rule): rewrite `developer-guide/backend/plugins.md` and `frontend/plugins.md` registration sections, `contributing.md` (Hono, manual mkdir, `bun test`), `packages-vs-plugins.md`, `plugin-distribution.md`; add a "write your first plugin" tutorial from scaffold to published; an index page "how to contribute X" across extension points. Every break gets a **Plugin** bullet in `user-guide/installation/upgrading-to-1-0.md`. Regenerate the docs index.

## Order

1. Phase 0 and A1, A2 (small, unblock everything).
2. B1 + B2 (type shape the rest builds on), then F1 + F2.
3. B3, B4, B5, F3, F4.
4. B6, B7, F5, F6, F7, F8.
5. A3 to A8, docs throughout.
6. A9 only if time allows; otherwise decide explicitly that it is post-1.0 (it can be additive later).

Each step: migrate every caller, regenerate snapshots / SDK / docs index, changeset with `BREAKING CHANGES:`, `bun run typecheck`, `bun run lint`, `bun run test`.
