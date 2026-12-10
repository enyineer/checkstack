# Plugin developer DX before 1.0.0

Goal: make it much easier to register plugin functionality before the 1.0.0 API freeze. Breaking changes are fine. **No deprecations:** every old form is refactored or removed, and every caller in the repo is migrated in the same change. 1.0.0 ships with zero `@deprecated` exports and zero `meta.deprecated` procedures.

Source: three read-only audits (backend registration, frontend registration, authoring lifecycle), 2026-12-10. File references are from those audits; re-verify before editing.

## Guiding principles

0. **Data never breaks.** APIs may break before 1.0.0, but an existing install must upgrade with its data intact. Persisted ids (access rules, resource types, capabilities, grants, stored configs, automation and GitOps definitions, AI skills that name tools) stay byte-identical where possible; where a persisted value or shape must change, a new forward-only migration rewrites it (`migrations.md`), tested against a database that already holds the old data. Every step's report lists its migrations.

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

**A9 (in 1.0, see Decisions).** Single-package plugins (`checkstack.type: "plugin"` with `src/{common,backend,frontend}` entry points).

## Phase 3b: platform services and shared patterns (second audit + research)

Added after a gap audit of the code and research into Backstage, Grafana, VS Code, Shopify, Strapi, Sanity, Medusa, NestJS, Fastify and Module Federation (2026-12-10).

**P1. `env.registerJob` / `env.registerWorker`.** One scheduled once-per-cluster job is ~30 lines and 4 constants today (11 copies; 30 hand-written `consumerGroup` literals; queue names are global strings). New: `env.registerJob({ id, cron, retries, run })` namespaces queue, group and job id by plugin, runs once per tick across pods, catches and logs, and reconciles orphaned schedules. `env.registerWorker<T>({ id, retries, handler })` returns a typed `enqueue`. `queueManager` stays for advanced use.

**P2. `defineSettings`: one declaration per setting set.** 34 hand-written get/set procedure pairs, each with contract entry, handler, form and toast; `ConfigService` takes `(id, schema, version, migrations?)` on every call. New: `defineSettings({ id, version, schema, migrations, default, access, ai })` in common emits the get/update procedures and the `Versioned`; `env.registerSettings(def, { onChange })` implements them (redacted reads, change event); `settings.get(def)` in handlers; F3's settings page renders the form from the same schema. `ConfigService`'s tuple signature is removed.

**P3. One definition shape for every registry.** Health strategies, notification strategies, actions, triggers, integration providers, telemetry sources, status widgets and dashboard blocks disagree on config field name (`config` / `connectionSchema` / `configSchema`), versioning (telemetry sources and status widgets have no `Versioned`, so stored configs cannot migrate), icon type and verb (`addProvider`, `contribute`, `registerSourceType`, `register`, ...). New: every definition is `{ id, label, description?, icon?: LucideIconName, config: Versioned<T> }` and every extension point exposes `register(def)`; registries move out of `coreServices` into scoped extension points; extension point ids follow one pattern. Keep an explicit `idNamespace` override for the status-page widgets incident registers under `statuspage.*`. Dashboard data sources register once (`registerDataSource(spec, { snapshot })`), not twice.

**P4. One secrets model.** Three overlapping mechanisms (`x-secret` in place, `${{ secrets.X }}` references, `configSecret({ id })` extraction), the docs call picking the wrong one the most common source of duplicated secret code, and the service refs live in `secrets-backend`. New: one `secret()` schema marker; the framework picks the channel from where the schema is registered; one `coreServices.secrets` facade. Secrets are always encrypted, redacted on read and excluded from AI output.

**P5. Typed cross-plugin clients.** 257 `rpcClient.forPlugin(XApi)` calls create implicit dependencies with no optional-plugin story, and 133 tests hand-roll `as unknown as RpcClient`. New: `registerInit({ clients: { catalog: CatalogApi, notifications: optional(NotificationApi) } })` declares the init-order edge, makes optional dependencies explicit and is mockable with `createMockRpcClient(...)` from test-utils.

**P6. Signals wired by the framework.** Today four manual points (`createSignal`, 84 `broadcast` calls, a frontend `signals:` list only to recover `resourceKey`, `signalScopeMeta` / `foreignSignals`), and forgetting `signals:` silently falls back to blanket invalidation. New: the backend sends `resourceKey` in the envelope (frontend registry removed); `proc({ emits: SIGNAL })` broadcasts after a successful mutation; list-query scope inferred.

**P7. Small platform helpers.**
- `env.onUserDeleted(({ userId, tx }) => ...)` replaces the user-cleanup hook copied in 7 plugins.
- Typed errors: `notFound("Incident")` / `orThrow` helpers (301 `new ORPCError`, 109 `NOT_FOUND`); optional contract-level typed errors the frontend can branch on.
- `operationType` derived from `ai.effect` instead of hand-set on ~600 procedures.
- Raw-string ids missed by B7: `connectionProviderId`, `ActionDefinition.requiredAccessRules`.
- Root `bun run generate` and `bun run check` umbrellas over the 6 `generate:*` and 12 `check:*` scripts.
- Drop hand-written `[plugin]` log prefixes (the logger is already plugin-scoped).

**P8. Audits run by the framework, not copied tests.** 12 `migration-chain-contract`, 41 `config-bounds`, 31 `ai-exposure` (with hand-kept `EXPECTED_EFFECTS` maps) and 18 `input-bounds` tests are copied per package; the migration-chain one is already enforced by the `Versioned` constructor. Run config and input bounds at registration time (dev, test) and in `doctor`; delete the copies.

**P9. Extension point robustness (from Backstage).** A single-owner variant that throws on a second contributor; failures attributed to the contributing plugin, so one bad module does not read as a host failure; every extension point can list what is registered on this instance (feeds the AI discovery tools and a generated catalog page).

## Phase 3c: frontend glue

**G1. Mutation feedback in one place.** 211 `useMutation`, 213 `toastError(toast, "Failed to ...", error)`: `useMutation({ toast: { ok, fail } })`.

**G2. `useConfirm()`.** Replaces 53 `[deleteId, setDeleteId]` states around 59 `<ConfirmationModal>`s: `if (await confirm({ title, variant: "destructive" })) del.mutate(id)`.

**G3. `useEditorForm`.** Bundles the editor footguns (43 `gcTime: 0`, 58 `useInitOnceForKey`, dirty tracking, submit) into one hook; removes the 22 redundant `void refetch()` calls.

**G4. `<QueryBoundary>`.** One loading / error / empty ladder instead of 43 + 70 hand-written ones (builds on `list-states.md`).

## Phase 3d: distribution, compatibility and tooling (from research)

**D1. Host compatibility range.** Plugins declare `checkstack.engines: "^1.0.0"` (VS Code `engines`, Grafana `grafanaDependency`); the host refuses an incompatible plugin at install and load with a clear message.

**D2. `plugin-pack` validates before it packs** (Grafana plugin validator): manifest, compatibility range, shared dependencies against the host's list, IA placement, `meta.ai` / `meta.docs` coverage, config and input bounds. This is `doctor` (A5) run automatically.

**D3. Compatibility check in CI** (Grafana `is-compatible`): diff the plugin's imports of `@checkstack/*` against the published API snapshots and report what changed.

**D4. Shared-deps preset with mismatch warnings.** A7 plus: the host logs plugin name, package and both versions on a shared dependency mismatch.

**D5. Persona testing.** Playwright fixtures and a dev-server persona switcher (admin, team-scoped editor, read-only, guest) with seeded roles, plus a "gate matrix" helper asserting nav and route visibility per persona (extends A4, A8).

**D6. Generated catalogs.** A "slots and extension points" reference page generated from `createSlot` / `createExtensionPoint` definitions (id, context type, example), also readable by `ai.getGuidance`.

**D7. Codemods only as internal tooling.** There are no third-party plugins yet, so there is nothing external to migrate and no published `migrate` command. Where a break touches many in-repo call sites (toasts, `register*` argument removal, `Text` labels), a throwaway codemod is fine for migrating the monorepo, but it is not shipped. No compatibility bridge: 1.0.0 ships only the new forms.

## Decisions (settled 2026-12-10)

- **i18n: prepare labels in 1.0 (L1).** Every user-facing `label` / `description` / `title` on plugin definitions (routes, settings descriptors, slots, actions, triggers, strategies, providers, kinds, capabilities, tour chapters) becomes `Text = string | MessageRef`. A `MessageRef` is `{ key, default }` declared through a plugin-scoped `defineMessages(pluginMetadata, { ... })`; the host resolves it with an English-only resolver in 1.0. Translations can then ship after 1.0 without a type change. Backend-rendered text (notifications, emails, AI tool descriptions) uses the same `Text` type.
- **Visibility gates become data (V1).** The only code gates today are ~8 nav `isVisible` functions, and every one reads `isAuthenticated`, `accessRules` or `managesAnyTeam`. Together with F2 they become one serializable `Gate`: `{ procedure } | { signedIn: true } | { anyRule: [...] } | { managesAnyTeam: true } | { public: true } | { all: Gate[] } | { any: Gate[] }`. The shell, command palette, AI tools, docs generator and `doctor` evaluate the same gate without loading plugin code. Function `isVisible` is removed.
- **Operator enable / disable / reorder of extensions: not adopted.** Checkstack's IA is fixed by design (`ia-placement.md`), unlike Backstage where adopters assemble the app; reordering would contradict it, and whole plugins can already be disabled in the plugin manager. Revisit only with a product need.
- **Single-package plugins in 1.0 (A9, now required).** `checkstack.type: "plugin"`, one package with `common`, `backend` and `frontend` entry points (package `exports`), split by the loader and `plugin-pack`. The three-package form stays supported (core plugins keep it); the scaffold defaults to one package for third parties.
- **Query-level authorization in 1.0 (Z1).** A new `instanceAccess` list mode where the owning plugin turns the caller's grants into a database filter (`listFilter: ({ grants }) => SQL`), replacing post-filtering (`listKey`) for list endpoints, so pages are filtered before limit/offset. `listKey` is removed once every list endpoint is migrated; behavioural tests per principal kind (rlac.md) cover each.

## Rejected from the research

- Compatibility bridges / legacy adapters (Backstage `legacyPlugin`) and a published migrate codemod: there are no third-party plugins to migrate, and bridges contradict "no deprecated interfaces in 1.0.0".
- Sandboxed UI extensions in a Web Worker (Shopify): strong isolation, but a different product model; out of scope.

## Phase 4: docs

In the same changes as the code (architecture rule): rewrite `developer-guide/backend/plugins.md` and `frontend/plugins.md` registration sections, `contributing.md` (Hono, manual mkdir, `bun test`), `packages-vs-plugins.md`, `plugin-distribution.md`; add a "write your first plugin" tutorial from scaffold to published; an index page "how to contribute X" across extension points. The plugin-author part of `user-guide/installation/upgrading-to-1-0.md` describes the 1.0 API as it is (no third-party plugins exist to migrate), rather than listing every intermediate break. Regenerate the docs index.

## Order

1. Phase 0 and A1, A2 (small, unblock everything).
2. B1 + B2 (type shape the rest builds on), then F1 + F2.
3. B3, B4, B5, F3, F4.
4. B6, B7, F5, F6, F7, F8.
5. P1, P2, P3, P4, P5 (platform services; P3 and P4 touch every registry, so before third parties build on them), then P6 to P9.
6. G1 to G4, A3 to A8, D1 to D7, docs throughout.
7. L1 (Text type) and V1 (Gate type) land with B2 / F1 / F2, since they change the same definition types; Z1 lands with B2's `instanceAccess` union.
8. A9 after A3 to A7 (it reuses the scaffold, pack and federation helpers).

Each step: migrate every caller, regenerate snapshots / SDK / docs index, changeset with `BREAKING CHANGES:`, `bun run typecheck`, `bun run lint`, `bun run test`.
