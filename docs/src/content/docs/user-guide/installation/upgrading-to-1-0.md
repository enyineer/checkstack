---
title: Upgrading to 1.0
description: Every breaking change in Checkstack 1.0 grouped by plugin, for API clients, plugin authors and operators, with what to do instead.
---

Checkstack 1.0 is the first stable release and every public package moves from 0.x to 1.0.0. This page lists the breaking changes in one place, grouped by plugin, so you can check your integrations, your plugins and your runbooks before you upgrade. It complements the general [Upgrading](/checkstack/user-guide/installation/upgrading/) steps (pin the image tag, back up, read the release notes).

Who should read what:

- **API clients and MCP users** (scripts, the generated SDK, CI jobs): read "API paths and versions", then the **API** bullets of the plugins you call.
- **Plugin authors** (third-party backend, frontend and common packages): read "Extension points and shared packages", then the **Plugin** bullets of the plugins you build on.
- **Operators**: read "Operator checklist" and the **Ops** bullets. Page addresses redirect, so bookmarks and stored notification links keep working.

> [!NOTE]
> From 1.0 on, a breaking change to an RPC contract ships as a new contract version served next to the old one, and a breaking change to any other public package is a major bump. See [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/). The release notes and the per-package changelogs are the authoritative list; this page is the readable summary.

## API paths and versions

Every plugin contract is now versioned. The versioned paths are `/api/<plugin>/v1/...` and `/rest/<plugin>/v1/...`. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) are a permanent alias of v1, so a client that only used paths and kept working procedure names needs no change. OAuth redirect URIs and the plugin HTTP handlers (OAuth callbacks, better-auth, WebSockets) are not versioned and keep their paths.

What does break an API client is a renamed or removed procedure, because the REST path and the oRPC envelope key follow the procedure name:

```bash
# 0.x
curl -H "Authorization: Bearer $TOKEN" "$BASE_URL/api/catalog/getSystems"

# 1.0 (the unversioned path still works as an alias of v1)
curl -H "Authorization: Bearer $TOKEN" "$BASE_URL/api/catalog/v1/listSystems"
```

If you use the generated SDK, regenerate it (`bun run generate:sdk`); it follows the contract version and marks deprecated procedures with `@deprecated`. AI tool names follow the procedure names too (`catalog.getSystemContacts` is now `catalog.listSystemContacts`), so saved prompts and MCP allow-lists that name a renamed tool must be updated.

Across all plugins, public inputs gained bounds (`.max()` on ids, names, descriptions, free text and arrays; integer ranges on limits and counts). A request that used to pass with an oversized value now fails validation with `BAD_REQUEST`. The per-plugin bullets below name the limits that matter.

Every id in a request (`id`, `ids`, `fooId`, `fooIds`) is a non-empty string of at most 255 characters, defined once as `ResourceIdSchema` (with `MAX_RESOURCE_ID_CHARS`) in `@checkstack/common`. A longer or empty id is rejected with `BAD_REQUEST`. Where a bullet below still says an id is limited to 200 characters, the limit is 255 in 1.0 (a loosening, so no valid request breaks). A repo-wide test (`scripts/id-bounds.test.ts`) fails when any contract input accepts an unbounded id, and `findUnboundedIdFields` from `@checkstack/common` lets a plugin author run the same check on their own contract.

## Extension points and shared packages

These changes affect plugin authors regardless of which plugin they extend.

### @checkstack/common and @checkstack/frontend-api

- **Plugin** `createRoutes` throws when a plugin mounts outside its default `/<pluginId>` or a noun reserved for it in `RESERVED_MOUNTS`. `resolveRoute` returns the mount-aware path (`fullPath`), so links that resolved `/catalog/...` now resolve `/systems/...`. Code that compares `location.pathname` to hard-coded old paths must switch to `resolveRoute`. Every route needs an `ia` placement and a `gate` (both required by the type); old URLs go in `legacy: [...]`.
- **Plugin** `NavEntry` lost `group`, `label` and `order`; placement comes from `RouteSpec.ia`. `NAV_GROUP_ORDER`, `NAV_GROUPS_COLLAPSED_BY_DEFAULT`, `NavGroups`, `NavGroupName` and `legacyNavGroupToIaNode` are removed, and so is the runtime mapping of a leftover `nav.group` / `nav.label` / `nav.order`: a route without `ia` is no longer placed in the sidebar (`bun run check:ia` fails), so declare `ia` on the `RouteSpec`. The `NavEntry` type alias is removed (use `NavPresentation`).
- **Plugin** `PluginRoute.title` is removed (the page name is `route.ia.label` on the `RouteSpec` in `*-common`), and so are `PluginRoute.standalone` (use `chrome: "none"`) and the derived `AppRoute.standalone` / `AppRoute.title` (read `AppRoute.chrome === "none"`). `isScopePaused` is removed; use `!isRelativeTimeRange({ range })` together with your own pause flag.
- **Plugin** `@checkstack/frontend-api`, `@checkstack/backend-api`, `@checkstack/cache-api`, `@checkstack/cache-utils` and `@checkstack/test-utils-backend` now have an `exports` map (`.` and `./package.json`, plus `./test-utils` on backend-api). Deep imports of internal files no longer resolve; import from the package root.
- **Plugin** `@checkstack/common` removed `ChartMetaAnomalyEnabled` (narrow against `ChartMetaAnomalyNumeric | ChartMetaAnomalyCategorical`), `ExtractOperationType`, `InferProcedureMetadata`, `isMentionHref` (use `parseMentionHref`), `assertValidPluginId` and `isStatusKind`.
- **Plugin** `@checkstack/common` exports `ResourceIdSchema`, `MAX_RESOURCE_ID_CHARS` and `findUnboundedIdFields` for bounded ids. `@checkstack/telemetry-common` no longer re-exports `ResourceIdSchema` and `MAX_RESOURCE_ID_CHARS`; import them from `@checkstack/common`.
- **Plugin** `NavbarLeftSlot`, `NavbarCenterSlot` and `NavbarRightSlot` are removed from `@checkstack/frontend-api`. Mount headless components (synchronizers, guards, registrars) on `ShellHeadlessSlot`, the search trigger on `TopBarSearchSlot` and top bar controls on `TopBarActionsSlot` (`metadata: { position: "notifications" | "account", priority? }`).
- **Plugin** `FrontendPlugin.extensions` accepts only extensions built by `extensionScope(pluginMetadata)` (`ext.slot`, `ext.metadata`, `ext.headless`, `ext.dashboardWidget`) or by `createSlotExtension` / `defineMetadataExtension` / `defineHeadless` / `defineDashboardWidget`. A raw `{ id, slot, component }` literal no longer compiles, `metadata` is required when the slot declares it, and a metadata-only extension needs no `component: () => null`. `apis` is optional; drop `apis: []`.
- **Plugin** `tourChaptersExtension` is removed from `@checkstack/tips-common`; declare `tour: { contribution, stepDone? }` on `createFrontendPlugin`. `registerIncidentMentions` and `registerMaintenanceMentions` are removed in favour of the `mentions` field (`registerMentionRoutes` stays for custom code, but plugins declare `mentions`).
- **Plugin** `registerSubjectKind`, `getSubjectKindRenderer`, `registerSubscriptionSubControls` and `getSubscriptionSubControls` are removed from `@checkstack/notification-frontend`. Contribute a metadata-only extension to `SubjectKindSlot` or `SubscriptionSubControlsSlot` (build the latter's metadata with `subscriptionSubControls({ spec, component })`). A plugin module no longer registers anything at import time.
- **Plugin** `createSlot(id, { contextKey })` declares which context values a per-row slot's fillers depend on. In development `ExtensionSlot` warns once per slot about context values rebuilt on every render. `CatalogSystemActionsSlot`, `SystemStateBadgesSlot` and `NavItemDecoratorSlot` declare a `contextKey`.
- **Plugin** `HomePageSlot` is removed (`@checkstack/frontend-api`). Contribute a `HomeViewSlot` view instead. `/` no longer opens the home dashboard by default; it is Home's `dashboard` view (`/?view=dashboard`).
- **Plugin** The time-range grammar (`TimeRangeSchema`, `resolveTimeRange`, presets, refresh intervals) lives in `@checkstack/common`. Import it from there (see dashboards).
- **Plugin** Third-party plugins created with an older scaffold: the scaffold now adds `@checkstack/eslint-plugin` and `checkstack.configs.recommended`; add them to keep the Porcelain visual rules in your own lint run.

- **Plugin** `instanceAccess` is a discriminated union on `by`: `id` (`param`), `listFilter`, `record` (`key`), `create`, `parent` (`type`, `idParam`), `parentRecord` (`type`, `key`), `bulk` (`idsParam`), `type` and `global`. The old object forms (`idParam`, `listKey`, `recordKey`, `parentScope`, `bulkManage`, `typeScoped`, `global: true`) are removed. A procedure on a `defineResource` rule must declare a mode (compile error otherwise); `{ by: "global" }` is the explicit opt-out. Resource types in modes are the branded `ResourceType` (`fooResource.type`); a platform package uses `foreignResourceType({ qualified })`.
- **Plugin** `listKey` is removed with no post-filter replacement. A list or search over a team-scopable type declares `{ by: "listFilter" }`; the handler reads the caller's scope with `readScopeOf({ context })` and applies it in SQL (`readScopeSql`, or `filterIdsByReadScope` in memory), so pages and totals count only readable rows. `context.listAccess` and `readableIdPage` are removed. 34 list and search endpoints moved to this mode.
- **Plugin** `getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix` and dependency `getBulkWarnings` filter their system-keyed records by read access on `catalog.system` (`parentRecord`). Before, the filter checked system ids against a type nobody holds grants on, hiding every row from team-scoped callers.
- **Plugin** `docs` and `ai` are required by type on every `user`, `public` and `authenticated` procedure (a `service` procedure may not carry `ai`). `check:ai-exposure` and `check:api-docs` keep their other checks.
- **Plugin** `rpc.registerRouter` registers the access rules the contract uses; call `env.registerAccessRules` only for rules no procedure carries. The boot validation that every rule a contract uses is known stays.
- **Plugin** `qualifyAccessRuleId` is removed; read `rule.qualifiedId` (`plugin.resource.level`). Rule ids, resource types and persisted grants are unchanged, so no data migration is needed.
- **Plugin** Backend plugins have one init phase. Contribute to extension points from `init` through `env.getExtensionPoint(ref)`; calling it inside `register()` throws. The handle is bound to the calling plugin, so registrations take ONE argument: `registerAction(action)`, `registerTrigger(trigger)`, `registerKind(definition)`, `registerTool(tool)`, `contribute(source)` and the rest no longer take `pluginMetadata`. Calls made before the owner registers are buffered and replayed in order, so plugin init order does not matter. `register()` keeps `registerInit`, `registerService`, `registerExtensionPoint` and the access declarations only.
- **Plugin** `init` may return a value; `afterPluginsReady` receives it as `initResult`, typed. Replace module-level `let` holders that bridge `init` and `afterPluginsReady` with it.
- **Plugin** An extension-point owner registers a factory, `env.registerExtensionPoint(ref, ({ plugin }) => handle)`, instead of one shared object. `ExtensionPoint<T>` types the handle `T`; use `plugin` for ownership and ids. Because contributions can arrive during other plugins' `init`, read registries lazily rather than snapshotting them during your own `init`.
- **Plugin** `registerSearchProvider` from `@checkstack/command-backend` is now the `searchProviderExtensionPoint` handle: `env.getExtensionPoint(searchProviderExtensionPoint).registerSearchProvider({ ... })`.
- **Plugin** Subscription specs are declared once, in `init`: `env.getExtensionPoint(notificationSubscriptionExtensionPoint).registerSubscriptionSpec(spec)` (from `@checkstack/notification-backend`). `env.registerSubscriptionSpecs`, the `pluginDependencies` ordering it fed and the second `notificationClient.registerSubscriptionSpec` call in `afterPluginsReady` are removed. notification-backend persists the specs on the new `coreHooks.pluginsReady` hook, after every `afterPluginsReady` finished.
- **Plugin** `rpc.implement` is replaced by `implementContract(contract)` from `@checkstack/backend-api`. It returns the oRPC builder with the correlation and auth middleware already applied; `autoAuthMiddleware` and `correlationMiddleware` are no longer exported. A router built without the auth middleware used to run every handler for every caller, including anonymous callers on rule-gated and service-only procedures, with no error at build, boot or typecheck; that mistake can no longer be made.
- **Plugin** The status-page widget type id is `<idNamespace ?? contributing plugin>.<id>`. Built-in widgets contributed by healthcheck, incident and maintenance keep `statuspage.` through `idNamespace`.


### Plugin API changes

Routes, visibility and settings pages now share one model. These breaks affect every frontend and common package; the developer guide pages [Frontend routing](/checkstack/developer-guide/frontend/routing/), [Frontend access gating](/checkstack/developer-guide/frontend/access-gating/) and [Settings descriptors](/checkstack/developer-guide/frontend/settings/) show the new shapes.

- **Plugin** `PluginRoute` loses `accessRule`, `manageCapability`, `nav` and `isVisible` and takes a required `gate` (`Gate` from `@checkstack/common`). One gate guards the route, shows or hides its sidebar entry and decides whether the command palette offers it. `NavPresentation`, `ManageCapability`, `NavVisibilityContext` and `isNavEntryVisible` are removed. Map `accessRule: r` to `{ anyRule: [r] }`, `accessRule` plus `manageCapability` to `{ procedure: <the procedure the page calls> }`, a signed-in `isVisible` to `{ signedIn: true }` and an open page to `{ public: true }`.
- **Plugin** The `Gate` union is `{ procedure } | { signedIn } | { anyRule } | { managesAnyTeam } | { inAnyTeam } | { public } | { all } | { any }`. `{ inAnyTeam: true }` admits a member or manager of any team. A gate is plain data and has no function form.
- **Plugin** Where the old route guard and the old sidebar entry disagreed, the single gate follows the sidebar: the Systems, Groups and Environments pages, the personal and platform settings pages and the signals explorer no longer open by URL for callers their entry hid. A settings route is now guarded by its settings gate (the union of its sections), so a caller who can see no section no longer opens an empty page.
- **Plugin** A `{ procedure }` gate admits a caller only when the procedure's `userType` admits them. A guest whose Anonymous role holds a manage rule no longer passes a gate derived from an authenticated-only procedure.
- **Plugin** `AccessApi.useRouteAccess` is replaced by `useGateAccess(gate)` and `useGatePrincipal()`. `SettingsPrincipal` and `evaluateSettingsGate` are replaced by `GatePrincipal` and `evaluateGate`. `describeWhoCanChangeRoute` and the `gates` argument of `describeWhoCanChange` are removed; call `describeWhoCanChange({ gate })`.
- **Plugin** `SettingsGate` (`accessRule`, `anyAccessRule`, `manageCapability`, `requiresAuth`, `anonymous`) is removed; a settings section's `gate` is a `Gate`. `requiresAuth` becomes `{ signedIn: true }`, `anonymous` becomes `{ public: true }`, `anyAccessRule` becomes `{ anyRule: [...] }`.
- **Plugin** A settings page produces its routes. `defineSettingsPage` takes `routes: { page?, section?, legacy? }`, `section.route: { key, legacy? }` and `subRoutes: [{ path, label, key, legacy?, gate? }]`, and the hand-written settings `RouteSpec`s are removed. In `*-common/src/routes.ts` export `settingsRouteMap(page)` (combine with `mergeRoutes` when the plugin has other routes). Existing route ids, paths and legacy paths are unchanged. `FrontendPlugin.settings.pages[]` is `{ descriptor, load, sectionLayout?, sectionLoads?, subRouteLoads?, scope? }` and `settings.sections[]` is `{ contribution, load?, scope? }`.
- **Plugin** `iconName` on `SettingsPageDescriptor` is renamed `icon` and takes a Lucide icon name.
- **Plugin** Every settings page now has a `/:section` route below its path (for example `/settings/access/:section`), a deep link to one section. A page with a bare `/:param` sub-route (`/settings/secrets/:name`, `/settings/integrations/:providerId`) has the same URL shape, so it gets no section route. New route ids: `announcement.manageSection`, `auth.apiTokensSection`, `pluginmanager.installedSection`, `satellite.listSection`, `triage.wallLinksSection` and `usage-reporting.settingsSection`.
- **Plugin** `ia` is required on every `RouteSpec` (the bare path string is removed) and typed. A listed placement (`ia.parent` without `listed: false`) requires `icon` (a Lucide icon name), which replaces `nav.icon`. `ia.parentRoute` is a local route key of the same `createRoutes` call, or the route object for another plugin (`parentRoute: catalogRoutes.routes.systemDetail`); the old `"plugin.key"` string throws. `createRoutes`'s `mount` is typed from `RESERVED_MOUNTS`.
- **Plugin** Tour anchors are built with `navAnchor(IaNodes.systems)`, `navAnchor(someRoutes.routes.x)` or `navAnchor(someSettingsPage)` instead of `"nav:node:..."`, `"nav:route:..."` and `"nav:settings:..."` strings. The resulting anchor ids are unchanged.
- **Plugin** The system hub tab `emptyState.actionId` string is replaced by `emptyState.action`, the `SystemActionsSlot` extension itself, so a typo is a compile error. The action's persisted id is unchanged.
- **Plugin** `bun run check:manage-capabilities` now audits gates (`auditGateCapabilities`) instead of `manageCapability` fields, and `check:ia` no longer reports a missing placement, a nav entry without a listed placement or a settings group mismatch (the compiler and the descriptor guarantee them). New `scripts/route-stability.test.ts` and `scripts/gate-visibility-matrix.test.ts` pin every route id, path, legacy path and gate verdict.

### @checkstack/ui

- **Plugin** `StatusBadge` has a new API (`{ status, label?, size?, bordered? }`). Removed: `StatusCard`, `MetricTile`, `AnimatedNumber`, `useAnimatedNumber`, `HealthBadge` (use `StatusBadge` with `healthStatusToKind`), `RadialGauge` (use `KpiValue` with `GraduatedScale` or `SloScale`), `UptimeRibbon` (use `HeartbeatStrip`), `AmbientBackground` (render on `bg-background`), `pillToneStyles` and `neutralToneStyle` (read `statusKindStyles[kind]`, or render `StatusPill` / `StatusBadge`).
- **Plugin** One status vocabulary: `StatusPillTone`, `pillToneKind` and `StatusTone` (`ok`, `warn`, `down`, `unknown`, `info`) are removed from `@checkstack/ui`. `StatusPill` takes `status: StatusOrNeutral` (from `@checkstack/common`) instead of `tone`: `ok` becomes `up`, `warn` `degraded`, `down` `down`, `unknown` `nodata`, `info` and `"neutral"` `neutral`. A `DataTableFacetOption` colours a pill with `status?: StatusKind` instead of `tone`.
- **Plugin** The `icon` prop of `PageHeader` / `PageLayout` is removed. `confirmationVariantStyles` lost `iconBg` / `confirmClassName`, and `confirmButtonVariant("danger")` returns `"destructiveSolid"`. `Button` `outline` is an alias of `secondary`.
- **Plugin** `Badge` lost the `success`, `warning` and `info` variants (use `StatusBadge` for a status, or `secondary` / `outline` for a plain label). `DetailCard` lost its ignored `surface` prop (`DetailCardProps` is plain `HTMLAttributes<HTMLDivElement>`) and the duplicate export `detailCardSurfaceFlat` (use `detailCardSurface`). `chartCardChromeClass` takes no argument (`chartCardChromeClass()`). The `surface-2` colour token, the `--surface-2` CSS variable and the `bg-surface-2` / `surface.2` classes are removed (use `surface`).
- **Plugin** The `@checkstack/ui` `exports` map no longer exposes `./src/*`; only `./src/fonts.css`, `./src/themes.css`, `./src/vite-monaco`, `./src/components/CodeEditor/generateTypeDefinitions`, `./code-editor`, `./tailwind-preset` and `./package.json` resolve. The integration script editor typings no longer declare `IntegrationScriptResult.externalId`; return `{ id }`.
- **Plugin** Design tokens change globally: `--primary` is ink (no longer violet), `--ring` is cobalt, `--info` is neutral grey, the `aurora-*` colours and `.aurora-blob`, `.ambient-grid*`, `.aurora-icon-stroke`, `aurora-float-*` CSS are removed, resting shadows render nothing, the type scale and radius are clamped and density tokens use a 4px grid. `border-strong` is darker for 3:1 contrast. Every plugin built with `@checkstack/frontend/tailwind-preset` picks this up.
- **Plugin** `PerformanceProvider` no longer runs the automatic FPS probe, so devices are no longer switched to low-power mode automatically; motion is reduced only by the user's Reduce motion setting or the OS. It no longer needs a `ToastProvider`. `manualLowPower`, `toggleManualLowPower` and `setManualLowPower` are removed from `usePerformance()`; use `reduceMotion` / `setReduceMotion`.
- **Plugin** A `Select` trigger without a visible label needs its own `aria-label`.

### @checkstack/backend-api

- **Plugin** `wrapInEmailLayout` renders a new layout (ink header, flat card, ink call-to-action button). Anything that matches the old HTML or colours must be updated.
- **Plugin** Removed `RouteOptions`, `getAggregatedFields`, `isChartMeta`, `validateRouter`, `isColorSchema`, `isHiddenSchema`, `isTemplatableSchema` and `getOptionsResolverMetadata`. `createMockRpcContext` is no longer exported from the package root (it pulled `bun:test` into the production entry point); import it from `@checkstack/backend-api/test-utils`.
- **Plugin** `baseStrategyConfigSchema.timeout` is an integer of 100 to 600000 ms (`MAX_TIMEOUT_MS`); every health-check strategy that extends it, including the log, metric and trace stream strategies, rejects a larger or fractional timeout.
- **Plugin** New `parseStoredConfig({ schema, data, onBoundViolation })` and `Versioned.parseStoredAssumingV1({ rawData, onBoundViolation })`: bounds are enforced on WRITE, and a READ of a stored config that only violates bound-type issues keeps the stored value and reports the field paths once. Use them when you read your own stored configs so an upgrade never locks anyone out; `ConfigService.get` already does.

### Settings, config schemas, secrets and registries (backend plugins)

The developer guide pages [Plugin settings](/checkstack/developer-guide/backend/settings/), [ConfigService](/checkstack/developer-guide/backend/config-service/), [Secrets](/checkstack/developer-guide/backend/secrets/) and [Registries and extension points](/checkstack/developer-guide/backend/registries/) show the new shapes. Stored data is unchanged: config ids, versions, encrypted secrets, `${{ secrets.NAME }}` references and registry ids keep loading, and every old row is read through the same migration chain.

- **Plugin** `ConfigService` takes one object. `get(id, schema, version, migrations)` becomes `get({ id, config })` where `config` is a `Versioned` (`new Versioned({ version, schema, migrations })`); the same applies to `getRedacted`, `set({ id, config, data })` and `delete({ id })`.
- **Plugin** New `defineSettings({ id, version, schema, migrations, default, access, ai })` in `@checkstack/common` emits the get and update procedures with `meta.ai`, and `env.registerSettings(definition, { onChange })` implements them (redacted reads, merge updates, a config-updated event). Register settings BEFORE `rpc.registerRouter`: the host merges the settings procedures into the router, and a later call throws. `implementContract` and `registerRouter` omit settings procedures, so a router no longer implements them. `coreServices.settings` reads and writes a definition from a handler (`get`, `getRedacted`, `set`, `update`, `reset`).
- **Plugin** One secret marker: `secret()` (and `secret({ id })` for the extraction channel) from `@checkstack/common`. `configSecret` and `configString({ "x-secret": true })` are removed; the stored value is the same (encrypted in place, or an extraction marker), so existing rows load unchanged.
- **Plugin** `coreServices.secrets` (`resolver` and `internal`) replaces the three secret service references `secretResolverRef`, `secretAdminRef` and `internalSecretsRef`.
- **Plugin** Queue and cache plugins, and integration providers, use the registry definition shape `{ id, label, description?, icon?, config: Versioned }`. `displayName` becomes `label`; `configVersion`, `configSchema` and `migrations` are folded into `config`; an integration provider's `connectionSchema` becomes `config`. The API response fields (`displayName`, `connectionSchema`, `configSchema`, `configVersion`) are unchanged.
- **Plugin** The `Versioned` helpers and `parseStoredConfig` moved to `@checkstack/common` (`@checkstack/backend-api` keeps re-exporting them, so backend imports keep working; a `*-common` package imports them from `@checkstack/common`).
- **Plugin** Config schemas are audited at registration in development and test: an undescribed field or an unbounded string, number or array fails the contributing plugin's boot with every issue listed. The per-package copies of the migration-chain, `meta.ai` effect and "every field is described and bounded" tests are removed because the platform enforces them.
- **Plugin** New `createSingleOwnerExtensionPoint` for a slot only one plugin may fill (a second contributor fails its boot, naming both plugins). A contribution that throws now names the contributing plugin and the extension point. New `pluginmanager.listExtensionPoints` (and an AI read tool) lists every extension point with what each plugin registered.

### create-checkstack-plugin and @checkstack/scripts

- **Plugin** The scaffolded contract renames `getItems` to `listItems` (paginated: `limit` default 50 and maximum 200, `offset`), declares `meta.ai` on every procedure and throws `NOT_FOUND` as an `ORPCError`. The scaffolded frontend drops `title` and the `PageLayout` `icon`, and the standalone root pins `@checkstack/eslint-plugin` at `^1.0.0` (was `^0.1.0`). Re-scaffold or apply the same edits to a plugin created with an older scaffold.

## Operator checklist

- **Ops** The interface is redesigned in place with a new sidebar, top bar and breadcrumbs. There is no switch back. Every old page URL redirects with its query string (see [Navigation changes](/checkstack/user-guide/reference/navigation-changes/)), so bookmarks and links in stored notifications keep working, but anything that compares against the old path (scripted UI tests, wiki links you want to keep tidy) should use the new address.
- **Ops** Display text changed to sentence case across the UI and backend-registered names ("Create incident", "Avg response time", "Satellites" instead of "Fleet", "Log stream" for the log health-check strategy, "Sign out"). Ids, keys and stored values are unchanged; anything that matches the old text (e2e specs, scripted UI checks) must use the new text.
- **Ops** A system with no checks and no issues shows "No data" in its page header (it showed "Up"). A `minor` incident severity is shown as "Informational" everywhere; the stored and API value stays `minor`.
- **Ops** The favicon and document title change while the app is open when a system is degraded, down or in maintenance.
- **Ops** Emails use a new layout. The SMTP default button colour is ink; a stored button colour equal to the old blue default (`#3b82f6`) is treated as not customised and also becomes ink, a custom brand colour is kept. Slack attachment colours use the new status hexes. A status page's brand colour now colours links and the focus ring, not the primary button.
- **Ops** Plugin migrations build indexes on existing tables online automatically; there is nothing to run beforehand (see [Upgrading](/checkstack/user-guide/installation/upgrading/)).
- **Ops** The 1.0 release tightened limits on many configuration fields (authentication strategies such as LDAP, SAML and GitHub, integration connections, notification channels, queue and cache settings, health-check strategies). A configuration saved by 0.x that exceeds a new limit still loads after the upgrade, so nobody is locked out. Checkstack logs one warning per configuration naming the plugin, the config id and the field paths ("exceeds the 1.0 limit; save the config to fix"). Open the configuration and save it to bring it within the limit; a new value that exceeds the limit is rejected on save.
- **Ops** Settings are reorganized into Personal, Organization and Platform. GitOps secrets are managed on **Settings > Organization > Secrets**.
- **Ops** Visitors who are not signed in see nothing by default. The Anonymous role no longer gets read access to systems, groups, environments, health check status, incidents, maintenances, SLOs, anomalies and dependencies automatically, and the upgrade removes those grants from it once. Published status pages, wall links and the right to open public dashboards keep working. If guests should see data (for example the panels of a public dashboard), add the rules back to the Anonymous role under **Settings > Organization > Teams and access > Roles** (or apply a guest preset under **Guest access**); they are not re-added on later upgrades. The sidebar only lists pages the visitor may open, and live updates reach a guest's browser only for data the Anonymous role may read.
- **Ops** Roles now hold capabilities instead of a flat list of access rules, and the upgrade converts your roles automatically on the first start. Nobody gains or loses access except in the cases listed here. It runs once, under a database lock, so several pods starting together are safe, and it logs one line per converted role. What happens:
  - Every custom role keeps exactly the access it had. Rules that a whole capability covers become that capability; any leftover rule stays on the role as an "extra rule". The role keeps no base preset (`none`).
  - The built-in `users` role is gone. If it only held what the Viewer preset holds, its members (users and applications) move to Viewer and the role is removed. If you had customized it (added rules, or removed a default), it stays as a custom role named "Users" with exactly its access, and new users get Viewer.
  - New users, users created by an admin and first-time external logins get Viewer. Viewer is computed from every view-level capability on your instance, so if your old `users` role was uncustomized, its members now also see anything viewable that your old defaults did not cover (a view capability a plugin added since). LDAP and SAML group mappings that named `users` now mean Viewer. Dashboards that were visible to the `users` role become visible to Viewer.
  - The Admin role is the wildcard `*` and the Viewer, Responder and Editor presets are read-only and computed live. Editing one is no longer possible; create a custom role that starts from it.
  - The Anonymous role is converted exactly. Rules no public endpoint uses (granting them never had an effect) are dropped, and only guest-safe capabilities can be granted to it from now on. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/#guest-access) for the guest presets.
  - Seven access rules were merged or renamed, and grants are rewritten in place (see the plugin sections): `auth.users.create.manage` to `auth.users.manage`; `auth.roles.create.manage`, `auth.roles.update.manage` and `auth.roles.delete.manage` to `auth.roles.manage`; `ai.skill-create.manage` to `ai.skill.manage`; `triage.acknowledgement.manage` to `triage.issues.operate`; `dependency.map.read` to `dependency.dependency.read`; `secrets.secret.use.manage` to `secrets.secret-reference.operate`; and `notification.notification.send.manage` to `notification.notification.operate`.
- **Ops** Where the access-rule merges widen access: a role that held only ONE of `auth.roles.create.manage`, `auth.roles.update.manage` or `auth.roles.delete.manage` now holds `auth.roles.manage` and can do all three. A role that held `dependency.map.read` (and not `dependency.dependency.read`) can now also read dependencies, because the map and the list are one view. A role that held `notification.notification.send.manage` now holds `notification.notification.operate`, which sits on the Responder level. Check these roles under Settings > Organization > Teams and access > Roles after the upgrade.
- **Ops** Teams own systems and attached things follow. A team's role on a system now applies to what is attached to it, for incidents, maintenances, health checks and SLOs (dependencies, system dashboards, streams and status pages follow too; automations are not attached to a system and keep their own grants). This is additive: nobody loses a grant. A team that is Viewer, Responder or Editor of a system can now also read, operate or change the incidents, maintenances, health check assignments and SLOs linked to it without a grant on each one. Maintenances follow the "any linked system" rule like incidents; health checks and SLOs follow the "every linked system" rule for changes. Creating an incident, maintenance or SLO no longer asks for an owning team when the creator's team already has a role on the system. Existing per-resource grants keep working next to what is inherited.
- **Ops** Team roles are now four: Viewer, Responder, Editor and Owner. Responder is new (read and operate: acknowledge, post updates, resolve, run) and sits between Viewer and Editor. Existing Viewer, Editor and Owner grants keep their meaning. Sharing a resource with other teams (the Team access editor, Scope to team) now needs the **Owner** role on it (or the global manage rule or `auth.teams.manage`); an Editor team can no longer add or remove other teams. Check which team owns the resources you delegate. The operate level of a rule used to be treated as manage for team grants; it now maps to Responder, so a team Editor still passes and a team Viewer does not.
- **Ops** A private system now hides everything attached to it, not just the system. An incident whose linked systems are all private is hidden from a caller who holds the global incident read rule but has no team role on any of those systems. An incident that also touches a system that is not private stays visible. If an operator reported "I can no longer see incident X", check whether its systems are private.
- **Ops** Role changes are checked against what the person making them holds: you can only grant capabilities you hold yourself, you cannot change the access of a role you hold, and the last admin cannot be removed or demoted.
- **Ops** Opt-in anonymous usage reporting is new. Nothing is sent until a platform administrator chooses a level, which the first administrator to sign in is asked to do (a dialog that can be postponed). To decide for every instance up front, set `CHECKSTACK_USAGE_REPORTING=off|basic|usage|errors`; `DO_NOT_TRACK=1` forces `off`. An environment value means nobody is asked. Outbound HTTPS to `usage.checkstack.dev` is needed only when you opt in (override with `CHECKSTACK_USAGE_REPORTING_ENDPOINT`). See [Usage reporting](/checkstack/user-guide/reference/usage-reporting/).

## Plugins

### ai

- **Access** `ai.skill-create.manage` is removed; use `ai.skill.manage` (create, edit and delete skills). `ai.chat.read`, `ai.skill.read` and `ai.memory.read` are now granted to signed-in users by default, so every Viewer can chat; the assistant can only use tools the person's own access allows.
- **API** `listConversations` takes an optional `{ limit }` (default 100, maximum 200) and is bounded.
- **Plugin** `@checkstack/ai-backend`: removed `systemSignalsExtensionPoint`, `SystemSignalsExtensionPoint`, `SystemSignalsContributor`, `SystemSignalsContribution`, `createGatedSystemSignalsContributor`, `mergeSystemSignalsMaps`, `collectSystemSignals`, `createSystemIssuesTool`, `toSystemIssuesOutput`, `SystemIssuesInputSchema` and `SystemIssuesOutputSchema` (and their types). Contribute a `TriageIssueSource` to triage instead.
- **API** The `system_issues` AI tool keeps its name but is the projection of `triage.getIssues`: it returns `groups` per system with `issues`, plus `checkedSources`, `inaccessibleSources` and `failedSources`.
- **Plugin** `ai-frontend` no longer contributes to the catalog's system slots (slot extension ids changed from `ai.system-meta.memories` to `catalog.*`). It exports `loadSystemMemoryButton`; the "Assistant Memories" button takes `systemId` / `systemName`.
- **Ops** The Assistant is a right-hand panel (Ctrl+J / Cmd+J) and the full view `/assistant` is no longer a sidebar entry. `/api/ai/chat` accepts an optional `pageContext` on a user turn.

### anomaly

- **Access** Suppressing, unsuppressing and muting need the new `anomaly.anomaly_feed.operate` rule and read access to the system (manage on the system is no longer required). Muting your own notifications is personal and needs only sign-in. `getAnomalyConfig` and `getAnomalyAssignmentConfig` need health check configuration read (`healthcheck.healthcheck.read`).
- **Access** Team roles now reach anomalies through their system: a team Responder on a system can suppress and unsuppress its anomalies, a Viewer can only read them. Editing detection settings follows the health check, so it needs the Editor role on every system the check is assigned to. Anomalies and triage issues of a private system are hidden from callers without a team role on it.
- **API** `listAnomaliesPage`: input fields `from` / `to` are renamed `startDate` / `endDate`; `states` accepts at most 10 entries and `cursor` at most 500 characters. `getAnomalies.limit` is an integer 1 to 500 (default 50).

### announcement

- **API** `dismissAnnouncement` takes `{ id }` instead of `{ announcementId }`. Titles are limited to 200 and messages to 5000 characters.

### api-docs

- **Plugin** `@checkstack/api-docs-frontend` no longer re-exports `apiDocsRoutes`; import it from `@checkstack/api-docs-common`.

### auth

- **Access** `auth.users.create.manage` is removed; use `auth.users.manage`. `auth.roles.create.manage`, `auth.roles.update.manage` and `auth.roles.delete.manage` are removed; use `auth.roles.manage` (create, update and delete roles). Roles that held only one of the split rules now hold the merged rule. Assigning roles to a user needs `auth.users.manage`. The OAuth scope `checkstack:write` also expands to every `*.operate` rule.
- **API** New `getCapabilities` (the capability catalog grouped by feature, with presets and guest presets), `previewRoleChange` (dry run of a role change: every validation issue, capabilities gained and lost, affected users) and `getReplacedRoles` (service use). `createCustomRole` and `updateCustomRole` take `basePreset`, `addedCapabilities`, `removedCapabilities` and `extraRules`. `getRoles` now returns `kind` (`preset`, `custom` or `anonymous`), `basePreset`, `capabilities` (`added`, `removed`, `effective`) and `extraRules` next to the existing fields. The deprecated flat-list `createRole` and `updateRole` procedures are removed (also from the SDK and the AI tools); use `createCustomRole` and `updateCustomRole`. New AI tool `auth.proposeRole` and the "Designing roles" guidance.
- **Plugin** `@checkstack/auth-common` exports the role model (`resolveRoleCapabilities`, `validateRoleDraft`, `diffRoleAccess`, `holdsCapability`), the role id constants (`VIEWER_ROLE_ID` and friends, `DEFAULT_ROLE_ID`) and `GUEST_ACCESS_PRESETS`. The `isDefault` flag on an access rule is removed (there is no `users` role; nothing read it).
- **Plugin** Access declarations moved to `defineResource` and `defineAccessRule`. Removed from `@checkstack/common`: `accessPair` (use `defineResource(pluginMetadata, noun, { label, levels })` for a team-scopable resource, or `defineAccessRule` for a single rule), `access` (use `defineAccessRule`), `resourceType` (use the `type` of the `defineResource` result) and `AccessRule.isDefault` (declare a `view` capability). Every `*-common` package dropped its hand-listed `*AccessRules` array; use `resource.allRules` or `flattenAccessRules(xAccess)`. Backends call `env.registerResource(resource, { inherits })` instead of `registerAccessRules` plus `resourceResolverRegistry.register` plus `inheritance.register`. Rule ids and resource type strings are unchanged, so no stored role, capability or team grant needs a migration.
- **API** New `myAccessibleTypes` (`{ action?: "read" | "operate" | "manage", objectGrantsOnly?: boolean }`) lists the types the caller holds team grants on at a level; `myManageableTypes` is unchanged.
- **API** New `explainAccess` (`{ principal, target }`): why a user, application, guest, role or team can or cannot do something, with the sources, the blockers and the cheapest fix. Additive. A user may explain themselves; explaining others needs `auth.roles.read` plus `auth.users.read` or `auth.teams.read`.
- **API** Team roles gain `responder`: `writeRelation` takes `viewer`, `responder`, `editor` or `owner`, and the relation outputs of `listObjectRelations`, `listObjectRelationsBulk` and `listSubjectRelations` can return `responder`. The action inputs of `check`, `listAccessibleObjectIds`, `listMyAccessibleResources` and `hasAnyTypeGrant` accept `operate` (and `check` accepts `share`). `canCreate` takes an optional `parentAction`, `listObjectsForTeams` an optional `inheritedAction`. All additive.
- **Plugin** New extension point `resourceResolverRegistry.inheritance` (`@checkstack/backend-api`): a domain plugin registers `{ childType, parentType, kind, parentsOf, childrenOf }` so the type follows a team's role on its systems, and calls `linksChanged` after link changes. `@checkstack/common` exports the pure engine (`evaluateAccess`, `teamRolesSatisfying`, `TEAM_ROLES`). `TeamAccessAction` is now `read | operate | manage` (it was `read | manage`); a consumer that switched on it exhaustively must handle `operate`. See [Teams and resource-level access control](/checkstack/developer-guide/backend/teams/).
- **API** `accessRules` is renamed `getMyAccessRules` (`/api/auth/v1/getMyAccessRules`).
- **API** `deleteUser`, `deleteRole`, `deleteApplication`, `regenerateApplicationSecret` and `deleteTeam` take `{ id }` instead of a bare string.
- **API** The session and token inputs (`revokeMySession`, `revokePersonalAccessToken`, `listUserSessions`, `revokeUserSession`, `revokeAllUserSessions`, `deleteOAuthClient`) bound `id`, `userId` and `clientId` to 1 to 255 characters.
- **API** `getEnabledStrategies` no longer returns the legacy `type` field; use `clientFlow`.
- **API** Stricter input bounds: ids 1 to 255 characters (`ResourceIdSchema`), names 100, descriptions 500, passwords 1024, and relation and access-rule arrays are capped.
- **Plugin** `auth-frontend` no longer depends on the incident, maintenance, health check or catalog common packages. The slot extension ids changed from `auth.incident.access-meta`, `auth.maintenance.access-meta`, `auth.healthcheck.config-access-meta` and `auth.catalog.*` to `incident.access-meta`, `maintenance.access-meta`, `healthcheck.config-access-meta` and `catalog.*`. The owning plugins fill their own slots with auth's `ResourceManagedBy` and `ScopeToTeamAction`.
- **Ops** `/auth/settings?tab=*` redirects to the matching Settings section (Profile, API tokens, Teams and access, Sign-in).
- **Ops** The account menu no longer holds the theme, reduce motion and density toggles; they are on Settings > Personal > Appearance.
- **API** Strategy configs are bounded (a config saved by 0.x that exceeds a limit keeps loading until it is saved again; see the Operator checklist). LDAP: `url` 2048; `bindDN`, `baseDN`, `searchFilter` 1024; `bindPassword` 4096; attribute names (`usernameAttribute`, `attributeMapping.*`, `groupMapping.memberOfAttribute`) 128; `groupMapping.mappings` at most 500 entries with a non-empty `directoryGroup` (1024) and `checkstackRole` (128); `tlsOptions.ca` 65536; `timeout` an integer 100 to 120000 ms. SAML: `idpMetadataUrl` and `idpSingleSignOnUrl` 2048; `idpMetadata` 1048576; `idpEntityId` 1024; `spEntityId` non-empty (1024); certificate and key fields 65536; attribute mappings and `groupMapping.groupAttribute` 512; `groupMapping.mappings` at most 500 entries with a non-empty group and role. GitHub: `clientId` 512, `clientSecret` 1024.
- **Plugin** `AuthSettingsPage` and `TeamsPage` are replaced by `AccessSettingsPage` and `SignInSettingsPage`; the theme and tips user-menu toggle items are removed in favour of Settings > Personal > Appearance (`/settings/appearance`, `themeRoutes` in `theme-common`).

### automation

- **Ops** Automations are not attached to a system, so team roles on a system do not reach them. They keep the global rules and direct team grants.
- **Access** New `automation.automation.operate` rule: `manualRun` (Run now) and `cancelRun` no longer need manage. Per-automation run history opens with a team grant on the automation.
- **Plugin** The automation dispatch dependency `healthCheckClient` is now `healthStateProvider` (filled through `automationHealthStateExtensionPoint`).
- **Plugin** `automationRoutes.routes.create` moved from `/automations/new` to `/automations/templates` (the old URL redirects). `playground` is a child page of the Automations page, and `allRuns` is new.
- **Plugin** The automation `state` condition picker shows no catalog data unless a plugin contributes it through `AutomationOptionsResolverSlot` under `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER`; `catalog-frontend` does. `automation-frontend` no longer contributes the system hub Automations tab (`catalog-frontend` does).
- **Ops** Automation trigger, action and event display names are sentence case ("Create incident", "System created").
- **Plugin** `automation-frontend` no longer exports the page modules `AutomationListPage`, `AutomationTemplatePickerPage` or `TemplatePlaygroundPage`, and no longer contributes the system hub Automations tab (`catalog-frontend` does). The `/assistant` full view is not a sidebar entry (`ia.listed: false`).

### cache and queue

- **API** cache `listEntries`: default limit 50, maximum 200. queue `listJobs`: default limit 50.
- **Plugin** `@checkstack/infrastructure-frontend` and `@checkstack/infrastructure-common` are removed together with `InfrastructureTabsSlot`. Queue and cache pages register through settings descriptors; the cache plugin contributes a section of Settings > Platform > Queue and cache. `/infrastructure/config?tab=*` redirects.
- **Plugin** `queueRoutes.routes.config` is removed; use `queueRoutes.routes.settings` or `settingsSection`.
- **API** Queue and cache provider configs are bounded. `queue-bullmq`: `host` non-empty and at most 253, `port` and `concurrency` integers, `db` an integer 0 to 255, `keyPrefix` 128, `password` 4096. `queue-memory`: `concurrency` an integer, `maxQueueSize` an integer up to 10000000, `heartbeatIntervalMs` an integer up to 3600000; its display name is now "In-memory queue". `cache-memory`: `maxEntries` an integer 1 to 10000000, `sweepIntervalMs` an integer up to 3600000; display name "In-memory cache". `cache-redis`: `host` 253, `db` an integer 0 to 255, and `password` is now a secret field (redacted on read; an existing plaintext value keeps loading) up to 4096.

### catalog

- **API** Renamed procedures (same input and output unless noted): `getSystems` to `listSystems`, `getGroups` to `listGroups`, `getViews` to `listViews`, `getSystemContacts` to `listSystemContacts`, `getSystemLinks` to `listSystemLinks`, `getSystemGroups` to `listSystemGroups`, `getSystemEnvironments` to `listSystemEnvironments`. Example: `/api/catalog/getSystems` is now `/api/catalog/listSystems`. The AI tools `catalog.getSystemContacts`, `getSystemLinks`, `getSystemGroups` and `getSystemEnvironments` are renamed the same way.
- **API** Inputs are bounded: ids 1 to 255 characters; `description` on `createSystem`, `updateSystem` and `createEnvironment` at most 10000; `teamId` at most 200; `addSystemContact.label` at most 120 and `email` at most 320; `reorderGroups.orderedIds` at most 1000; `setSystemEnvironments.environmentIds` and `resolveEnvironments.environmentIds` at most 500.
- **API** The `Environment` output has a required `isDefault: boolean`; hand-built `Environment` objects (fixtures, mocks) must set it. `setDefaultEnvironment` is new.
- **Plugin** `@checkstack/catalog-common` no longer exports `SystemDetailsSlot`, `SystemDetailsTopSlot`, `SystemEditorSlot`, `SystemMetaSlot`, `SystemSignalsSlot` or `SystemSignalsSlotContext`. Move a full panel to `SystemTabsSlot` (or `SystemTabSectionsSlot` inside a container tab), a summary to `SystemOverviewCardsSlot`, an editor or read-only fact to `SystemSettingsSectionsSlot`, and contribute a `TriageIssueSource` from the backend instead of a signals filler.
- **Plugin** `catalogRoutes.routes.config` (`/systems/config`) is removed. Management is a mode of the landing page: use `catalogConfigureHref({ create })` (`/systems?configure=1`). Old URLs redirect through `catalogLegacyRedirects`.
- **Plugin** Incident and maintenance detail links carry the originating system as `?fromSystem=<id>` instead of `?from=<id>` (`from` belongs to the global time range); old `?from=<id>` links are still read.
- **Plugin** The status-page builder reads system, group and environment pickers from `StatusPageScopeSourceSlot`, which `catalog-frontend` fills.
- **Plugin** `resolveSectionTone` and `SectionTone` (catalog-frontend) are removed. `getBadgeTone` (dependency-frontend) is replaced by `getBadgeStatus`, which returns a `StatusKind` or `neutral`.

### command

- **Plugin** `filterByAccessRules` takes an object (`{ items, userAccessRules, manageableTypes? }`) instead of positional arguments. `CommandSchema` and `Command` are removed.
- **API** `search.query` is limited to 200 characters. `command.search` results can have `type: "setting"`; code that switches exhaustively over the result type must handle it.

### dashboards

- **Access** System dashboards follow their system. A team role on the system reads its dashboards, and a dashboard of a private system is hidden from callers without a team role on it. Holding the global system read permission is no longer required to see a system dashboard (the dashboard permissions decide), and an owning team is optional when you create one.
- **Access** The organization-wide home dashboard needs the new `dashboards.home.manage` rule instead of `dashboards.dashboard.manage`. Choosing your own home needs only sign-in. `listDashboards` and `getDashboard` answer team-grant-only callers. New `getPublicAccessGaps` and a warning in the editor when a public dashboard has a data source guests cannot use.
- **Plugin** `@checkstack/dashboards-common` removed its re-exports of the time grammar (`resolveTimeExpression`, `resolveTimeRange`, `isRelativeTimeRange`, `TIME_RANGE_PRESETS`, `REFRESH_INTERVALS`, `describeTimeRange`, `pickGrain`, `zoomOutTimeRange`, `ResolvedTimeRange`, `TimeRangePreset`, `TimeExpressionSchema`, `TimeRangeSchema`, `RefreshIntervalSchema`, `TimeRange`). Import them from `@checkstack/common`.
- **API** Dashboard, system and team ids in inputs are limited to 255 characters.
- **Plugin** `DashboardViewProps.variant` includes `"kiosk"`; exhaustive switches must handle it.
- **Ops** Dashboards use the shell's global time range; the dashboard page no longer renders its own time controls.

### dependency

- **Access** Dependencies follow both of their systems. Reading needs a role on either system; creating, editing or deleting an edge needs the Editor role on BOTH systems (or the global manage rule). Before, only the source system was checked. The edge editor and the dependency map only offer systems you can change, and an edge you cannot change on both ends is read-only. An edge whose systems are all private is hidden from callers without a team role.
- **Access** `listDependencies` is public: the dependency map is part of "View dependencies" and works for guests whose Anonymous role holds it. `dependency.map.read` is deprecated and no longer enforced; use `dependency.dependency.read`.
- **API** Renamed procedures: `getDependencies` to `listSystemDependencies` (input `{ systemId, direction }` unchanged), `getAllDependencies` to `listDependencies` (AI tool `dependency.list` unchanged), `getWarnings` to `getBulkWarnings` (`systemIds` at most 500).
- **API** Inputs are bounded: ids 1 to 255 characters, `label` at most 500, `healthCheckRules` at most 100 cells, `saveNodePositions.positions` at most 5000 with finite `x` and `y`.
- **Plugin** `dependencyRoutes.routes.systemDependencies` is removed; link to the system's Dependencies tab (`catalogRoutes.routes.systemTab` with `SystemTabIds.dependencies`). The old `/dependency/system/:systemId` URL redirects.

### gitops

- **Access** New `gitops.provider.operate` rule: "Trigger sync" no longer needs manage.
- **API** The deprecated secret proxies `listSecrets`, `createSecret`, `rotateSecret`, `deleteSecret` and `getSecretUsage` and the `gitops.secret.read` / `gitops.secret.manage` access rules are removed; use the `secrets` plugin. A migration copies existing role grants to `secrets.secret.read` / `secrets.secret.manage`. Rotating or changing a secret still re-syncs referencing entities.
- **Plugin** `@checkstack/gitops-common` removed the `secret-field` compatibility re-exports (`SECRET_NAME_REGEX`, `SECRET_TEMPLATE_REGEX`, `secretNameSchema`, `secretTemplateSchema`, `collectSecretNames`); import them from `@checkstack/secrets-common`.
- **Plugin** `gitopsRoutes.routes.providers`, `status` and `secrets` are removed; use `home` or `section` with `{ section: "providers" | "status" }`. The kind registry moved to `/settings/developer/kind-registry`. The GitOps page has no Secrets tab (`SecretList`, `SecretEditor` and `SecretRotateDialog` were removed). Old URLs redirect.
- **API** `listProvenance` is paginated (`limit` 1 to 100, default 20, and `offset`), returns `{ items, total, limit, offset }` instead of an array, gained a `kind` filter, and its input is no longer optional. The new `listSyncedProvenance` (not exposed to AI) returns the synced entries for editor lock indicators, capped at 5000 with a `truncated` flag.
- **API** Provider and provenance strings are bounded: target 500, path pattern 1000, base URL a URL of at most 2000, token 4096, sync interval 60 to 86400 seconds.
- **Ops** Applying a `Healthcheck` through GitOps goes through the same duplicate guard as the API; a duplicate fails the reconcile with the collector's message.
- **Ops** The GitOps status page pages through the Sync errors and Orphaned lists (Previous / Next) instead of showing only the first 100 entries.

### healthcheck

- **Access** New `healthcheck.healthcheck.operate` rule: pause, resume and run now no longer need manage or manage on the system. Opening a check's configuration needs configuration read, which is an operate-level capability (Viewers see status only). `getSystemAssociations` and `getBulkAssignedHealthCheckCounts` need only the health status rule.
- **Access** Health checks follow their systems. A team's role on a system covers the checks assigned to it: Viewer reads the check and its assignments, Responder pauses, resumes and runs it, Editor changes it. A check assigned to several systems needs the role on every one of them for changes, and any one for reading. A check assigned only to private systems is hidden from callers without a team role. The assignment list shows a Viewer only the rows of systems they can read.
- **API** Input field `configId` is renamed `configurationId` on `getConfigurationAssignments`, `resolveEnqueueEnvironments` and `disassociateSystem`.
- **API** `getBulkSystemHeartbeat`: input fields `from` / `to` are renamed `startDate` / `endDate`.
- **API** `getHistory` and `getDetailedHistory` require `limit` to be an integer 1 to 100 (default 10) and `offset` an integer 0 or more; `getRunsForAnalysis.limitPerAssignment` must be an integer 1 to 1000; `maxBuckets` and `targetPoints` must be integers; the bulk reads (`getBulkAssignedHealthCheckCounts`, `getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHealthMatrix`, `getBulkHealthState`) accept at most 1000 system ids (`MAX_BULK_SYSTEM_IDS`).
- **API** Create and update configuration bound `name` (200), `strategyId` (200), `collectors` (50), per-collector `assertions` (100), `satelliteIds` (100) and `environmentIds` (200). The bulk reads (`getBulkAssignedHealthCheckCounts`, `getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHealthMatrix`, `getBulkHealthState`) accept at most 1000 `systemIds` (`MAX_BULK_SYSTEM_IDS`).
- **API** Strategy and collector configs of every `healthcheck-*-backend` plugin, `collector-hardware-backend` and the log, metric and trace stream strategies are bounded, and a stored config or GitOps manifest above a limit is rejected on save: hostnames 253, URLs 2048, identifiers (user, database, service, container, job, node) 255, credentials 1024, PEM material 65536, paths and OIDs 1024, commands and queries 10000, scripts and request bodies 100000, header names 256 and values 8192, list and record entries 100, timeouts an integer 100 to 600000 ms, Redis database 0 to 255, TLS `minDaysUntilExpiry` 0 to 3650, collector windows at most 86400 s. Secret and templatable markers are unchanged.
- **API** `createConfiguration`, `updateConfiguration` and `createAndAssign` reject a duplicate with `CONFLICT` when the collector reports one (currently one alert per log pattern: same stream and pattern).
- **API** Removed procedures `getAssignmentsForSatellite` and `ingestSatelliteResult` (the satellite bridge replaces them).
- **Plugin** `@checkstack/healthcheck-common` removed the output field `bucketSize` of `AggregatedBucketBase` (use `bucketIntervalSeconds`) and the exports `GetHealthCheckHistoryQuerySchema`, `StoredHealthCheckResultSchema`, `StoredHealthCheckResult`, `healthcheckSecretFieldPath` and `deriveHealthcheckSignals`. `HealthCheckStatusSchema`, `RunTimingsSchema` and `HealthCheckRunResultSchema` are now the `satellite-common` schemas (same shape).
- **Plugin** `healthcheck-frontend` removed the `components/editor/IDEStatusBar` re-export (import `IDEStatusBar` from `@checkstack/ui`).
- **Plugin** Health-check issues are contributed to triage as one issue per failing check and environment instead of one system-level signal. `/healthcheck/*` pages redirect.
- **Ops** Strategy, collector and chart metric names are sentence case. The log, metric and trace stream strategies are named "Log stream", "Metric stream" and "Trace stream".
- **Plugin** `HealthCheckConfigPage` and `HealthCheckHistoryPage` are replaced by `HealthChecksPage` and `HealthCheckRunsPage`. `HealthCheckStatusSchema`, `RunTimingsSchema` and `HealthCheckRunResultSchema` are now the `@checkstack/satellite-common` schemas (same shape). `resolveHealthBadge` returns `status: "degraded" | "down"` instead of `tone`.

### incident

- **Access** New `incident.incident.operate` rule (capability "Respond to incidents"): declare, update and resolve incidents, post and edit your own updates and manage links without being able to edit or delete. Internal updates need `incident-internal.read` (or manage). Incidents follow a team's role on their systems: a team Responder on a system can create, acknowledge, post updates to and resolve its incidents, a team Editor can also change and delete them, and an incident linked only to private systems is hidden from callers who have no team role on any linked system. Creating an incident no longer needs an owning team (choosing one is optional).
- **API** Removed procedures `createAutoIncident` and `resolveAutoIncident` (nothing called them); use `createIncident` / `resolveIncident`.
- **API** `listIncidents` uses the platform pagination shape. The input is `{ limit (1 to 100, default 20), offset, status, systemId, includeResolved, query }` and the output is `{ items, total, limit, offset }` instead of `{ incidents }` (newest first; `total` is exact for team-scoped callers). Callers that need every incident page through with `collectAllPages` (backend) or `useAllPagesQuery` (frontend); see [Pagination](/checkstack/developer-guide/architecture/pagination/). Bulk and create inputs bound `title` (200), `description` and `message` (10000), `systemIds` and `ids` (200).
- **API** Every incident payload has required `number` and `reference` (`INC-<n>`); clients that construct incident objects must include them. `incident.get` accepts the reference in place of the id.
- **Plugin** `incidentRoutes.routes.config` and `systemHistory` are removed (use `overview` and the system page's Incidents tab). `/incident/config`, `/incidents/config` and the per-system history URLs redirect.
- **Plugin** `getIncidentSeverityAccentClass` (incident-frontend) is removed. `incidentRoutes.routes.systemHistory` (and the maintenance equivalent) are replaced by the hub's Incidents tab: link to `resolveRoute(catalogRoutes.routes.systemTab, { systemId, tab: SystemTabIds.incidents })`.

### integration

- **Access** New `integration.integration.read` (list providers and redacted connections) and `integration.integration.operate` (test a connection) rules; the Integrations pages open read-only for readers.
- **API** `getConnection`, `deleteConnection` and `testConnection` take `{ id }`; `updateConnection` takes `id` instead of `connectionId`. `updateConnection` validates the merged config against the provider schema (`BAD_REQUEST` with one issue per field) and answers `NOT_FOUND` only for a genuinely missing connection; other failures are no longer reported as `NOT_FOUND`.
- **Plugin** Provider info no longer carries `supportedEvents` / `configSchema`. `@checkstack/integration-common` removed the webhook subscription, delivery log and event info schemas and types (`DeliveryStatusSchema`, `WebhookSubscriptionSchema`, `CreateSubscriptionInputSchema`, `UpdateSubscriptionInputSchema`, `DeliveryLogSchema`, `DeliveryLogQueryInputSchema`, `IntegrationEventInfoSchema`, `IntegrationDeliveryResultSchema`, `PayloadPropertySchema`, `EventPayloadSchemaOutputSchema`) and the signals `INTEGRATION_DELIVERY_COMPLETED` and `INTEGRATION_SUBSCRIPTION_CHANGED`.
- **API** `integration-script`: an inline script result is read from `id` only (the `externalId` alias is no longer accepted); `script` is limited to 1000000 characters, shell `env` to 200 variables (key 128, value 65536) and `workingDirectory` to 4096.
- **API** Integration provider configs are bounded. Jira: connection `baseUrl` 2048, `email` 320, `apiToken` 4096; `summary` 255, `description` and comment bodies 32767, `jql` 8192, `fieldMappings` at most 100, connection, project and issue-type ids non-empty. Teams (also the Teams notification channel): `tenantId` non-empty, at most 255 and matching `[A-Za-z0-9._-]+` (it is interpolated into the token URL), `clientId` non-empty 255, `clientSecret` 4096; post-message `teamId` / `channelId` 512, `title` 512, `body` 28000. Webex: `botToken` 4096, `markdown` 7439 (the Webex message limit), `roomId` 512. Webhook: `url` 2048, `customHeaders` at most 100 (name 256, value 8192), `body` 10 MiB, `retryOnStatus` at most 20 integers 100 to 599.

### logstream, metricstream and tracestream

- **Access** New `logstream.stream.operate` rule for muting and unmuting log patterns.
- **Access** Streams follow the systems they are linked to. A team role on a linked system reads the stream, changing it or its links needs the Editor role on every linked system, and a stream linked only to private systems is hidden from callers without a team role. `setSystemLinks` now also requires that a caller without the global stream manage rule can manage each system they ADD (before, read access was enough). Links to a deleted system are removed.
- **API** Request ids (`id`, `streamId`, `patternId`, `sourceId`, `systemId`, `systemIds`, `satelliteId`, `teamId`) are bounded to 1 to 255 characters (trace ids up to 128); the log search `text` to 1024 characters; `severityBands` / `bands` to the six bands; trace `serviceName` / `spanName` filters to 256 / 1024 characters. A request that used to pass with an oversized value now fails with `BAD_REQUEST`.
- **API** Streams have an optional `environmentId`; `LogStream`, `MetricStream` and `TraceStream` outputs carry a required `environmentId` (`string | null`), so hand-built stream objects must set it.
- **Plugin** `@checkstack/metricstream-common` removed `MAX_SCRAPE_INTERVAL_SECONDS` and `METRICSTREAM_TOKEN_DISPLAY_PREFIX_LENGTH`. `LogstreamService`, `MetricstreamService` and `TracestreamService` gain multi-stream and count methods and the trace storage port gains `searchSummariesInStreams` and `listForScope`; custom implementations and test doubles must add them. `PatternsTab` takes a required `streamName` prop.
- **Ops** "View trace" links open the trace in Explore > Signals instead of the trace stream's page. The stream plugins no longer add sidebar entries; streams are managed under **Settings > Organization > Telemetry**. Old `/logstream`, `/metricstream`, `/tracestream` URLs redirect.

### maintenance

- **Access** New `maintenance.maintenance.operate` rule (capability "Respond to maintenance"): close windows and post updates without scheduling or deleting. Internal updates need `maintenance-internal.read` (or manage). Maintenances follow a team's role on their systems: a Responder on any linked system closes the window and posts updates, an Editor on any linked system edits or deletes it, and a window linked only to private systems is hidden from callers with no team role on any of them. Creating a maintenance no longer needs an owning team.
- **API** `listMaintenances` uses the platform pagination shape. The input is `{ limit (1 to 100, default 20), offset, status, systemId, includeCompleted, query }` and the output is `{ items, total, limit, offset }` instead of `{ maintenances }` (latest start first). Page through with `collectAllPages` (backend) or `useAllPagesQuery` (frontend). Create, update and bulk inputs bound `title` (200), `description` and `message` (10000), `systemIds` and `ids` (200).
- **Plugin** `maintenanceRoutes.routes.config` and `systemHistory` are removed (use `overview` and the system page's Incidents tab). `/maintenance/config` and the per-system history URLs redirect.
- **Plugin** `getMaintenanceToneAccentClass` is removed; use the status model (`getMaintenanceStatusKind` returns a `StatusOrNeutral`).

### navigation, triage and theme

- **Access** `triage.acknowledgement.manage` is replaced by `triage.issues.operate` (acknowledge issues; read access to the system is enough). `getIssues` and `getIssueCount` are public: a guest whose Anonymous role holds "View issues" sees the triage Home view with current issues of non-private systems, without detail text, owners, acknowledgements or snoozes. Guests without it keep the sign-in card.
- **API** `navigation.clearFindabilityData` returns `deletedRows` as an integer 0 or more (shape unchanged); `star`, `unstar`, `reorderStarred` and `setPreferences` inputs gained descriptions only.
- **API** `triage.searchWallLinkSystems` defaults `limit` to 25 and `offset` to 0 and caps `offset` at 100000; system, environment, team and link ids are limited to 255 characters.
- **Plugin** `@checkstack/triage-backend`: the exported type `LegacySystemSignal` is renamed `SystemSignalInput` (`signalToDraft` is unchanged).

### notification

- **Access** `notification.notification.send.manage` is replaced by `notification.notification.operate` (send a notification to users).
- **API** `markAsRead` and `deleteNotification` take `id` instead of `notificationId`.
- **Plugin** Removed the unused service procedures `createGroup`, `deleteGroup`, `getGroupSubscribers` and `bulkSubscribe`, and the exports `CreateNotificationInputSchema`, `NotificationGroupInputSchema`, `ContactResolutionSchema`, `NotificationStrategyInfoSchema`, `UserNotificationPreferenceSchema`, `ExternalNotificationPayloadSchema`, `ExternalDeliveryResultSchema` and `TransactionalResultSchema` (and their types) from `@checkstack/notification-common`.
- **Plugin** `BulkSubscriptionStatusProvider` takes a generic `resources` prop instead of `systemIds` / `groupIds`.
- **Ops** `/notification/settings` is Settings > Personal > Notifications; channels, retention and delivery attempts are under Settings > Organization > Notification routing.
- **API** Notification channel configs are bounded. SMTP: `port` an integer 1 to 65535, `host` 253, `username` 512, `password` 4096, `fromAddress` 320, `fromName` 256, layout `logoUrl` 2048, colours 64, `footerText` 1000. Webhook: `timeoutSeconds` an integer, `url` 2048, `signingSecret` 1024. Slack, Discord, Gotify and Backstage: URLs 2048, tokens 512 (Gotify) or 4096 (Backstage), Backstage `defaultEntityPrefix` 256 and `entityRef` 512. Pushover: `apiToken` and `userKey` 512. Telegram: `botToken` 512, `chatId` non-empty and at most 128. Webex: `botToken` 4096, `personId` 512.

### pluginmanager

- **API** `events` is renamed `listEvents`.

### satellite

- **API** Satellite `name` and `region` are limited to 200 characters and `tags` to 50 entries of at most 200 characters.
- **Plugin** The satellite plugin no longer imports healthcheck packages: it owns `satelliteCheckBridgeExtensionPoint` and the result wire schema `SatelliteRunResultSchema`.

### script-packages

- **Access** The Packages section opens read-only with `script-packages.read` (nine getters relaxed from manage to read; the registry token is exposed only as `hasAuthToken`); every control that changes something still needs `script-packages.manage`.
- **Ops** The script sandbox is a section of **Settings > Platform > Script packages** (`/settings/script-packages/sandbox`), not a separate sidebar entry.

### secrets

- **Access** `secrets.secret.use.manage` is renamed `secrets.secret-reference.operate` ("Use secrets in configuration"). The legacy id is still honoured until the role migration.
- **API** `deleteSecret` takes `{ name, force? }` and rejects with `CONFLICT` a secret that is still referenced (including references the caller cannot see) unless `force: true`.
- **API** `setSecret` and `deleteSecret` authorize against the secret's team grants (`by: "id"`, `param: "name"`); callers without the global `secrets.secret.manage` rule need a grant on that secret. `listSecrets` items gain `rotateEveryDays`, `rotatedAt`, `rotationStatus` and `nextRotationAt`.
- **API** A `${{ secrets.NAME }}` reference in a secret env mapping is limited to 256 characters.

### slo

- **Access** SLOs follow their system: any role on the system reads its objectives, and creating, editing or deleting needs the Editor role on it (or the global SLO rule). The owning team is optional. An SLO of a private system is hidden from callers without a team role on it.
- **API** `SloDowntimeEvent.source` is always present (was optional). `getDowntimeEvents.limit` is 1 to 500, `getRecentMilestones.limit` 1 to 100, `getBulkObjectivesForSystems.systemIds` at most 1000, `getDailySnapshots` rejects a range longer than 3650 days and `excludedDependencyIds` accepts at most 200 ids.
- **Plugin** Removed the signals `SLO_STREAK_UPDATED` and `SLO_ACHIEVEMENT_UNLOCKED`. `sloRoutes.routes.config` and `configDetail` are removed (use `overview` and `detail`); `/slo`, `/slo/config` and `/slos/config` redirect to `/slos`.

### status-page

- **Access** Status pages follow the systems their widgets show. Reading needs a role on any shown system, editing needs the Editor role on every shown system, and a page showing only private systems is hidden from callers without a team role. Saving a layout that adds a system you cannot manage is refused unless you hold the global page manage rule.
- **Access** Publishing a page, custom domains and the subscriber list move to the new global `statuspage.publication.manage` rule ("Publish status pages"). Editing and unpublishing stay with `statuspage.page.manage`.
- **API** Public reads bound `slug` (200) and subscription tokens (500); `publishedEnvironmentIds`, subscription `categories` and `systemIds` are capped (200 / 20 / 500).

### telemetry

- **Access** The one-time grant backfill for migrated sources now also copies the roles a bound stream inherits from its systems, so a team whose access to the stream is only inherited keeps access to the migrated source.
- **Access** New `telemetry.source.operate` rule (test a connection). Rotating an ingest token or webhook secret needs the new admin rule `telemetry.source-credential.manage`; a team grant on a source alone no longer rotates its credential.
- **Plugin** `@checkstack/telemetry-backend`: `TelemetrySinkContribution.streamResourceType` is required (declare the qualified ReBAC type of your streams). `@checkstack/telemetry-common` removed `WIRE_RECORD_SCHEMAS` and `WireRecordMap`. `@checkstack/telemetry-frontend` removed `useLinkedStreamSignals`. `@checkstack/ingest-utils` no longer re-exports `@checkstack/otlp-wire`; import the OTLP wire codec (for example `encodeExportServiceResponse`) from `@checkstack/otlp-wire`.
- **API** `intervalSeconds` on telemetry sources is limited to 1 to 86400; the Kubernetes events `namespace` to 253 and selectors and `apiServerUrl` to 2048 characters.

### tips

- **API** `reset.tipIds` has at most 500 entries.

### Plugin development

- **Plugin** `@checkstack/backend-api`: new `env.registerJob`, `env.registerWorker`, `env.onUserDeleted`, `registerInit({ clients })` with `optional(...)`, `notFound` and `orThrow`. Hand-written `queueManager.consume` plus `scheduleRecurring` pairs, per-plugin `authHooks.userDeleted` subscriptions and `ORPCError("NOT_FOUND")` throws are replaced by them across the repository. Queue names, consumer groups, recurring-job keys, signal ids and the `auth.user.deleted` hook id are unchanged, so existing installs keep exactly one schedule per job and need no migration.
- **Plugin** `@checkstack/auth-backend`: `authHooks.userDeleted` is removed. Use `env.onUserDeleted`.
- **Plugin** `@checkstack/signal-common`: `createSignal` requires `scope` (`"plugin"` or `{ resourceKey }`). The envelope carries `resourceKey`. New `emitsSignal` helper; procedures may declare `meta.emits`.
- **Plugin** `@checkstack/frontend-api`: the `signals:` registry on `createFrontendPlugin` is removed; invalidation is derived from the signal envelope.
- **Plugin** `@checkstack/test-utils-backend`: new `createMockRpcClient`, `mockApi` and `mockClient`.
- **Plugin** `@checkstack/automation-backend`: `ActionDefinition.requiredAccessRules` takes access rule objects (not strings) and `connectionProviderId` is typed `<pluginId>.<providerId>`.
- **Ops** New root commands `bun run generate` and `bun run check` run every generator and check; CI still runs them individually.

## Where to find the full list

Every package lists its breaking changes under a `BREAKING CHANGES:` heading in its changelog and in the GitHub release notes. For the policy that governs future changes, see [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/). For where each page moved, see [Navigation changes](/checkstack/user-guide/reference/navigation-changes/).
