# @checkstack/test-utils-frontend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ui@2.0.1
  - @checkstack/frontend-api@1.0.1
  - @checkstack/test-dom-setup@1.0.0

## 1.0.0

### Major Changes

- fe5dedc: Reads and writes of the plugin client have Checkstack's own types. The library that keeps the cache is an implementation detail now, so a new major of it does not break a plugin. Caching, retries and invalidation work as before.

  BREAKING CHANGES:

  - `useGatedQuery` and the other gated reads take `GatedReadOptions` instead of TanStack Query's options: `keepPrevious: true` replaces `placeholderData`, `signalScope: "plugin"` replaces `meta: signalScopeMeta`, a `refetchInterval` function gets the last answer instead of the query object, and `retry` only accepts `false`.
  - `useMutation` takes `MutationProcedureOptions` and returns `MutationResult`, without the fields only TanStack Query knows.
  - `@checkstack/frontend-api` no longer exports `useQueryClient`, `QueryClient`, `QueryClientProvider`, `AppQueryClient`, `retryRead` and `retryReadOnMount`. Refresh another plugin's reads with `usePluginQueryInvalidation()`, and change a cached answer with `client.<procedure>.useCachedRead(input)`.
  - `renderPlugin()` returns `refetchAll()` instead of `queryClient`.

- fe5dedc: Personas run the same procedure evaluator as the real access API, so a test can no longer admit a caller the app refuses (or crashes on). `renderPlugin` serves a session (`auth.api`) derived from the persona.

  BREAKING CHANGES:

  - `createGateHarness`'s fake clients serve `useGatedQuery` as a `GatedRead` (ready from `setQueryData`, loading without an answer, failed for an `Error` value, denied without access) and no longer have `useQuery`.

- fe5dedc: Names are now required where a plugin declares something people read, and a problem's story is required.

  BREAKING CHANGES:

  - `PluginMetadata.title` is required. Add a `title` to your plugin metadata. Tests build metadata with `testPluginMetadata({ pluginId })`; the host uses `corePluginMetadata`; service-registry code that only needs the id takes `PluginIdentity`.
  - `defineAccessRule` requires a resource `label` (`AccessRule.resourceLabel`): add the noun people read, for example "Health check".
  - Automation actions, triggers, entity triggers and numeric-state triggers require a `category` (the picker group heading): add the group your item belongs to. The "Uncategorized" fallback is gone.
  - `CollectorStrategy.instanceNoun` (`{ singular, plural }`) is required, so health-check problems say "4 of 5 requests": add `{ singular, plural }` to your collector.
  - `report()` of a problem kind requires a `story` when `condition` is `"bad"`. Add a `story` to every bad report. A `"clear"` report may omit it: the platform keeps the latest story and freezes it at close.
  - Health-check strategies and collectors may contribute story links with the optional `storyLinks` hook; stream strategies add "Open stream" as the primary link and the story links the catalog system.
  - Problem story link resolvers hide a link only when the target is forbidden or gone (`hideUnavailableTarget`, `isAccessDeniedError`); other failures surface.
  - `ProblemSummary.headline`: problem lists show what is wrong under the title.
  - Team grant editors group resource kinds under their owning plugin.
  - The `no-raw-id-display` lint rule also covers `*.logic.ts` for plugin-defined ids.

- fe5dedc: Team members see the pages and commands their team role allows.

  - A page, menu entry or settings section now opens for every team role that may use it: a Viewer sees pages that only read, a Responder pages that operate. Before, only Editors and Owners did, although the server already allowed the calls.
  - Someone who may edit one object is no longer offered to create new ones when their team may not; the server refused that already.
  - The command palette offers a command when its page opens for you, also through a team. Before, it looked at global access only.
  - When the access service does not answer, a check for "any team access" fails instead of passing.
  - The "You can call" filter of the API reference no longer lists create calls for a team that may only edit.

  For plugin authors: `signalService.sendToAuthorizedUsers` takes `resourceId`. With it the signal goes to exactly the people who may read that object, team roles and private objects included.

  BREAKING CHANGES:

  - `CommandDefinition` and search results take `gate` (a `Gate`, usually the one of the page the command opens) instead of `requiredAccessRules` and `manageCapability`. `filterByAccessRules` is removed, and a result no longer tells the browser which rules it needs.
  - `GatePrincipal.manageableTypes` is replaced by `teamGrants` (`{ read, operate, manage, create }`), built with `teamGrantTypes(...)`. `auth.myTeamGrantTypes` returns the caller's.
  - A `{ procedure }` gate on a `create` procedure passes only for a creator grant, the declared parent or a declared sibling type. Give a page that also edits `{ any: [{ procedure: create }, { procedure: update }] }`.
  - `sendToAuthorizedUsers` no longer takes `pluginMetadata`.
  - `teamPersona({ roles })` in the frontend test kit sets the role a team holds.

- fe5dedc: @checkstack/test-utils-frontend exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `ProcedureLike`, `RouteOutcome`, `audiencePersonas`, `describeIdLeaks`, `navEntriesOfPersona`, `observeRoute`, `personasOfRoute`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: Checkstack 1.0.0.

  The platform release (`@checkstack/release`, the Docker tag, About page and
  stamped SDK version) goes from 0.149 to 1.0.0. Every public package takes a
  major bump for the 1.0 release: packages on 0.x
  become 1.0.0, and the few packages already past 1.0 move to their next major.
  From here on the RPC contracts, `*-common` exports, extension points, slots,
  routes, GitOps kinds and the SDK follow semantic versioning and the API
  stability policy (per-plugin contract versions at `/api/<plugin>/v<N>/...` and
  `/rest/<plugin>/v<N>/...`, deprecation before removal, committed API
  snapshots).

  The breaking changes of this release are listed in the individual changesets
  and consolidated in the "Upgrading to 1.0" guide
  (`/checkstack/user-guide/installation/upgrading-to-1-0/`).

  This release fixes three bugs that every 0.x version has. The upgrade repairs
  what they left behind by itself:

  - With the BullMQ queue, failed background work was tried once and then dropped,
    and an event several parts of Checkstack waited for reached only one of them.
  - A secret inside a group of settings could be stored unencrypted and returned
    when the settings were read (the custom CA certificate of an LDAP sign-in, an
    early Vault credential, the backup of integration connections).
  - A plugin that changed its id started with empty tables next to its old data.

  BREAKING CHANGES:

  - Removed packages (no 1.0 release; stop depending on them): `@checkstack/infrastructure-common` and `@checkstack/infrastructure-frontend` are removed. The Queue and cache settings page lives in `@checkstack/queue-frontend` / `@checkstack/cache-frontend` (`/settings/queue-and-cache`); old `/infrastructure/config` URLs redirect.

- fe5dedc: Frontend extension surface frozen for 1.0 (WP7 of the extensibility work).

  BREAKING CHANGES:

  - Slot ids follow ONE convention, `<pluginId>.<area>[.<name>]` (`core.<area>` for shell slots): the `plugin.` prefix is gone (`plugin.catalog.system-tabs` is `catalog.system-tabs`), camelCase ids are kebab-case (`dashboards.dataSource` is `dashboards.data-source`, `triage.wallLink.view` is `triage.wall-link.view`, `statuspage.widgetRenderer` is `statuspage.widget-renderer`, `voice.flowNodeEditor` is `voice.flow-node-editor`), the bare `dashboard` slot is `core.dashboard`, `core.home-section` is `core.home.section` and `forms.field-renderer` / `forms.options-resolver` are `core.forms.field-renderer` / `core.forms.options-resolver`. A plugin built against the old `*-common` carries the old id and must be rebuilt. Slot ids are not persisted in the database; the persisted dashboard widget ids (extension ids) are unchanged.
  - One ordering vocabulary: `order` (lower first, `SlotOrdering`). `priority` is renamed `order` in `DashboardSectionMetadata`, `TopBarActionsMetadata`, `SidebarTopBandMetadata`, `UserMenuItemsMetadata`, `AboutSectionsSlot` and `defineDashboardWidget`. `rank` is renamed `precedence` where it means override (`FieldRendererMetadata`, `defineFieldRenderer`).
  - `createSlot` defaults the metadata type to `SlotOrdering` instead of `undefined`; a filler may omit `metadata` whenever every field of the slot's metadata is optional, so adding an optional metadata field later is non-breaking. `SlotExtensionEntry.metadata` is `| undefined` for such slots.
  - The registry returns a slot's fillers in a deterministic order (`order`, then plugin id, then extension id) and the per-slot sort in `ExtensionSlot` is gone.
  - The registry rejects (throws) a duplicate plugin id (it used to warn and ignore), a duplicate `slot id + extension id`, a plugin installed at runtime whose extension ids, api refs, mention types or settings page ids are not prefixed with its plugin id, a plugin that provides a host-owned api (`core.logger`, `core.fetch`, `core.rpc`) or an api another plugin provides, and a runtime plugin whose routes sit under a reserved platform noun. `unregister` removes only the unregistering plugin's own extensions and its mention providers.
  - Eager `component` fillers render inside the per-plugin error boundary, like lazy ones.
  - `FrontendPlugin.apis` factories are resolved lazily and memoized (`createApiResolver`): `deps.get` works whichever plugin registered first and unrelated registrations no longer rebuild every API.
  - `RESERVED_MOUNTS` (a table naming first-party plugin ids) is replaced by `RESERVED_MOUNT_NOUNS` (the nouns only) plus `isReservedMountPath`; `MountOf<P>` is `/<P>` or a reserved noun. Only plugins bundled with the host may mount under a noun, enforced by the registry.
  - The `tour` field of `createFrontendPlugin` and `TOUR_CHAPTERS_SLOT_ID` / `PluginTour` are removed: list `defineTourChapters({ scope, contribution, stepDone })` (from `@checkstack/tips-common`) in `extensions`. `createFrontendPlugin` is the identity function.
  - `UserMenuItemsContext` is `{ userId }`: the raw `accessRules` list and `hasCredentialAccount` are removed (gate with `reads` or `accessApi.useGateAccess`).
  - `AppBannerSlot` (`core.shell.banner`) is added; the app shell no longer imports `@checkstack/announcement-frontend` (the announcement plugin fills the slot, and no longer re-exports `AnnouncementBanner`).
  - `TopBarScopeMetadata.kind` is an open `string`; `PaletteSlotResult` takes `Text` labels and an `IconName`; `MentionProvider.displayName` is `Text`.
  - The frontend loader takes the `default` export of a plugin module (or its single named plugin export) and fails on an ambiguous module instead of picking the first export; remote plugins load in parallel and register in a stable order; a remote that reuses a bundled plugin id is rejected loudly.
  - A slot context may not declare `key` or `ref` (compile error in `createSlot`).

### Minor Changes

- fe5dedc: Add `renderPlugin` to `@checkstack/test-utils-frontend`: it mounts a frontend plugin's route, extension or any element with the app-shell providers (query client, router, API registry with mocked RPC clients, gate evaluation, `ConfirmProvider`, toasts, text resolver) and renders it as a persona (`adminPersona`, `userPersona`, `teamPersona`, `guestPersona`). `mockApi` supplies typed procedure mocks and `result.calls` records what the page called.

  The DOM test setup moves to the new leaf package `@checkstack/test-dom-setup` so `@checkstack/ui` and `@checkstack/frontend-api` can keep using it without a dependency cycle; `@checkstack/test-utils-frontend/setup` still works.

  The backend, frontend and common scaffold templates each ship one real test that uses the harness.

- fe5dedc: Add `createGateHarness`: a rule-driven fake of the frontend access API and plugin clients, deriving every verdict from the real contract metadata, for tests proving a control hides without its access rule and shows with it.
- fe5dedc: Deleting a private system no longer makes what was attached to it visible. An incident, a maintenance, a health check or anything else that was private only through the system becomes private itself, and the teams of the system keep the role they had on it. If that cannot be stored, the system is not deleted.

  The same now happens when an edit takes something off its last system: a health check that is unassigned, a log, metric or trace stream that is unlinked, or a status page that stops showing any system stays private and keeps its teams. Switch off **Private** in its **Access** section to make it visible.

  A plugin that deletes an object other things are attached to calls the new service procedure `auth.keepChildrenPrivate` first. A plugin whose objects inherit access from a system calls `registration.beforeLinksChange({ id, parentIds })` before an edit that can remove a link.

- fe5dedc: Persona testing for plugin authors.

  `@checkstack/test-utils-frontend`:

  - `expectGateMatrix` / `buildGateMatrix` / `diffGateMatrix` evaluate every route gate of a plugin (its own routes and the ones synthesized from its settings pages and sections) for each dev persona (`admin`, `editor`, `viewer`, `guest`) without a browser, and assert which persona may open which page and see which sidebar entry. A mismatch lists every difference with the actual matrix.
  - `@checkstack/test-utils-frontend/playwright` now exports a `test` with a `persona` option (default `admin`) that signs the browser context in through the real dev-auth cookie before navigation, `asPersona` to switch mid-test, and `expectRoutePersonas` to visit each route as each persona and assert visible vs forbidden. `@playwright/test` is an optional peer dependency. `createPlaywrightConfig` also matches `*.e2e.ts` test files.

  `@checkstack/common`: `devPersonaPrincipal` derives the gate facts (`GatePrincipal`) of a dev persona from the same seed `checkstack-dev` writes.

  `@checkstack/scripts`: the frontend and single-package scaffolds ship a gate-matrix unit test (`gates.test.ts` over `route-audiences.ts`) and a persona e2e example (`e2e/personas.e2e.ts`).

- fe5dedc: Everything the plugin scaffolder produces works the first time: `bun install`, `bun run dev`, `test`, `lint`, `typecheck`, `generate`, `doctor` and `pack`, for the plain plugin and every family. CI proves it with the published packages in an environment that has nothing but Bun and git.

  - `bun run dev` runs the whole platform with its pages next to your plugin, so a health check type, a notification channel or a dashboard widget shows up where a user finds it. It needs no database, no encryption key and no `@checkstack/*-backend` of your own.
  - An error on save is shown with its file and line, in the terminal and in the browser, and the next save that compiles brings everything back. Requests wait while the backend restarts.
  - The scaffold asks for the author, the license and the repository (`--author`, `--license`, `--repository`) and no longer names Checkstack. It starts at version 0.1.0 and keeps its test files out of the package. Unknown options, an invalid scope and the id of a built-in plugin are refused with a clear message, and only Bun is needed (it used to call `npm`).
  - The published scaffolder contains `.gitignore` and the test setup again. npm leaves files with these names out of a package.
  - `doctor` also finds: Checkstack's author, license or repository on your plugin, the id of a built-in plugin, a second copy of React, zod or another shared package, an update schema that fills in defaults, every procedure that deletes a team-scoped resource without `deletes` (also `remove*`, bulk and global deletes), and contributions the host would refuse. A plugin in `devDependencies` is no finding any more.
  - `checkstack-scripts plugin-build` builds the frontend of a plugin. It needs no Node.js, never downloads a package during the build, and does not use the Vite config loader that Vite 9 removes.
  - `typeInto` in `@checkstack/test-utils-frontend` fills in a controlled field so React sees it, and test principals and personas accept access rule objects.
  - `@checkstack/tracestream-frontend` and `@checkstack/voice-frontend` ship their sources.

  This concerns plugin authors only; operators have nothing to do.

  BREAKING CHANGES:

  - `@checkstack/drizzle-helper` has no `drizzle.config.ts` any more. Use `"generate": "checkstack-migrate-generate"` as the script, as the scaffold does.
  - The `build` script of a frontend is `checkstack-scripts plugin-build`. Replace `vite build --configLoader runner` with it.
  - The dev server ignores `@checkstack/*-backend` packages your plugin lists to have a host. Remove them.
  - `scaffoldStandaloneWorkspace` and the standalone mode of the scaffolding functions take `ownership`.
  - Test principals and personas throw on an access rule id that is not qualified by its plugin.

- fe5dedc: The "SLO breached" problem records the measured availability over the window in its evidence (optional, so problems opened earlier still render) and its summary, and the problem page shows it next to the target. `renderProblemEvidence` in `@checkstack/test-utils-frontend` renders a problem kind's evidence renderer the way the problem page does; every kind's renderer now has a test, and a repository guard fails when a kind has no renderer, the renderer is not registered or it has no test.
- fe5dedc: Add the E2E id-leak guard. The Playwright `test` now runs an automatic `idLeakScan` fixture after every test that scans each open page's visible text and `title`/`aria-label`/`placeholder` attributes for UUIDs and fails the test with the id and element path. Elements inside `[data-id-display]` (`IdText`, `CopyableValue`) are exempt, and `test.use({ idLeakGuard: false })` opts a spec out. `findIdLeaks`, `findUuids` and `describeIdLeaks` are exported for specs that want to assert directly.
- fe5dedc: `renderPlugin` registers the plugin's `mentions` like the app does, and its result has `searchMentions` to check what the `#` picker offers.
- fe5dedc: Plugin-defined ids are shown by their display names everywhere. New display-name namespaces: `plugin` (pluginmanager-frontend, backed by the new `pluginmanager.getPluginTitles` procedure), `automationTrigger`, `automationAction` and `artifactType` (automation-frontend), `notificationStrategy` (notification-frontend), `resourceType`, `accessRule` and `authProvider` (auth-frontend).

  Raw ids no longer appear in automation run details, the trigger and template owner badges, the role editor, linked-account requests, team resource grants and coverage, resource pickers, delivery attempts, log pattern chips, storage backend labels, dashboard "not installed" messages, satellite readiness and the cache runtime panel. Home sections require a title. The `checkstack/no-raw-id-display` lint rule now flags `IdText` used as a definition label and names guessed from ids, `renderProblemEvidence` fails when a renderer prints a plugin-defined id, and the E2E id-leak scanner flags `<pluginId>.<slug>` text.

- fe5dedc: UI sweep fixes. Incidents, Maintenance, Systems, Systems > Groups and Environments, Automations, Dashboards, SLOs and Installed plugins offer their "create" action once: the empty state carries it and the page header no longer repeats it (and the empty state's copy now matches the header's: "Report incident", "Schedule maintenance", "Add system", "Add group", "Add environment"). The system "System status" banner keeps one link when its incident reference and its "Open INC-1" button went to the same place. The metric browser no longer says "N series series". Automation groups the user folded stay folded across refetches and filters (the accordion is controlled, no data key). An open trace is read from `?trace=`, so browser Back and Forward open and close it. Disclosure toggles of notification threads, channel settings, query editors and log rows report `aria-expanded`; the mobile cards of a system's incidents and maintenance and of automations are keyboard-operable `ClickableCard`s; the automation records section no longer puts a link inside `<summary>`.

  `@checkstack/test-utils-frontend` adds `disclosureContract` (the behavioural contract of every fold: real `aria-expanded`, one click is one toggle, a way back, focus stays, the state survives a re-render with new data), `expectNoDuplicateActions` / `findDuplicateActions` (no two controls in one landmark share an accessible name or an href; also exported from the Playwright entry) and re-exports `fireEvent`. `bun run check:disclosure` fails on a literal `aria-expanded`, a single Accordion without `collapsible` and an Accordion with a `key`.

- fe5dedc: `Tabs` and `CountPill` can say what they count: `problemWord` shows "54 errors", `totalNoun` explains a plain total. `ShownOnceDialog` is wide when it holds snippets.

  `TestGlobalScope` in `@checkstack/test-utils-frontend` gives a page under test the time range and environment of the top bar.

  BREAKING CHANGES:

  - `DateRangeFilter` is one list with the ranges and the words of the top bar ("Last 24 hours"), plus a range of your own. `PRESETS`, `detectPreset` and `getPresetRange` use the short ids of those ranges, and `DateRangePreset` holds only the ranges code names itself.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: System hub fixes for a team that owns a system without a global role, found in the 1.0 browser verification:

  - The Checks tab and the Overview's health-check card were empty for such a team although every call behind them succeeds: the hub's coarse read gate now also lets in a team grant on the system itself (what is attached to a system inherits read from it), while each query keeps its exact per-procedure gate.
  - `useProcedureAccess` (and so `useGatedQuery`) gates a call of a `listFilter` list like the backend does: the global rule or a team grant giving a readable object of the type. It treated the call as open and fired a guaranteed 403 (the Automations probe for a team with no automation). New `resolveCallGate` in `@checkstack/common`; the test personas use it too.
  - A `parentRecord` read (`getMaintenanceWindowsForRange`) no longer answers 403 to a team that owns the system when the result is simply empty; it is forbidden only when the caller has no grant of the parent type at all.
  - The health-check overview and its card gate their environment and maintenance-window lookups on the caller's access and name a system's own environments without the global environment rule.
  - The system rail lists a status page once per label instead of once per widget ("Test on Test" five times, "5 status page components").

- fe5dedc: Remove dead frontend code and unused dependencies, and move the hand-rolled system pickers to `ResourcePicker`.

  - Helpers and components only tests or stories used are deleted, along with about 90 unused package dependencies.
  - `variant="outline"` buttons use `variant="secondary"`.
  - Stream system links, the status page environment filter, the wall-link system and team pickers and the automation state-entity picker are searchable `ResourcePicker`s. Stream links offer only the systems you may link, searched on the server.
  - Every global-only or type-scoped read goes through `useGatedQuery`, so a team-scoped user no longer triggers a request that always returns 403 (automation editor registries and templates, status page widget types, secrets, platform notification defaults, trace stream picker, dashboards, telemetry source types and bindable streams).

- fe5dedc: `checkstack-dev` sets `BASE_URL` to the frontend's origin when it serves a frontend, so a custom `--frontend-port` is accepted by CORS and the auth trusted origin (it was the backend origin, and the app could not reach its backend). The Playwright `test` from `@checkstack/test-utils-frontend/playwright` signs a context in as a dev persona only when `persona` is set; unset, the dev server's own persona applies and real sign-in flows are untouched.
- fe5dedc: A failed assertion on a DOM element prints its markup. It used to print the whole React tree and document, which took seconds per attempt, so a `waitFor` that waits for an element to go away ran into the test timeout.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Plugin-defined ids no longer show as labels. The automation list no longer carries the trigger's event id (`automation.interval`) as a tooltip, and a trigger's collapsed card no longer prints it in its summary (the title already shows the trigger's display name). The secrets backend connection test names the backend by its label instead of its id. The Backstage "Client ID" help text no longer quotes the app-config path. The API reference is marked as an identifier area, since procedure names are its content.

  The E2E id-leak guard no longer reads a domain-qualified key such as `backstage.io/oidc-sub` as a plugin id, and `seedOncePerWorker` (with a repo guard) stops a spec's `beforeAll` seeding twice in one worker.

- fe5dedc: A procedure with no access rule no longer crashes a page. `resolveProcedureGate` threw for such procedures, so in rc.5 the system Checks tab ("Plugin contribution healthcheck.system-tab.checks failed to load") and the guest Home section crashed. It now returns a typed rule-less gate that every caller must handle, and the real access API agrees with the test persona API: a rule-less procedure admits every caller its userType admits, and a post-filtered read that needs sign-in no longer admits a guest.

  BREAKING CHANGES:

  - `resolveProcedureGate` and `resolveCallGate` return `ResolvedProcedureGate` (`ProcedureGate | NoRuleGate`) instead of throwing for a procedure with no access rule. Narrow on `kind === "noRule"` before reading `accessRule`.

- fe5dedc: `expectRoutePersonas` no longer reports a refused page as visible when the "Access denied" page, which shows the page's title, appears at the moment of the check.
- fe5dedc: `asPersona` and `expectRoutePersonas` work before the page opened anything. Without `test.use({ persona })` they failed with "Persona fixtures need a baseURL" on a fresh page, so `bun run test:e2e` failed in every newly scaffolded plugin.
- fe5dedc: Problem stories for the metric anomaly, SLO breach, log error spike, trace error spike, metric scrape failing and telemetry source failing kinds: a plain-language headline naming the real subject, findings grouped by symptom, facts with units, and links resolved by the owning frontend plugins (catalog, anomaly, slo, logstream, tracestream, metricstream, telemetry), hidden when the viewer cannot read the target. The telemetry evidence shows the source type's display name (new `telemetrySourceType` display-name namespace), and the anomaly evidence shows the metric's name instead of its collector path.

  BREAKING CHANGES:

  - `@checkstack/logstream-backend`: `logSpikeProblemReport` requires `linkedSystemIds`; pass the ids of the systems the stream is linked to.
  - `@checkstack/tracestream-backend`: `traceSpikeProblemReport` requires `systemIds`; pass the ids of the systems the stream is linked to.
  - `@checkstack/metricstream-backend`: `scrapeProblemReport` requires `systemIds`; pass the ids of the systems the stream is linked to.
  - `@checkstack/telemetry-backend`: `TelemetrySourceProblemRow` requires `sourceTypeName`; pass the source type's display name, or null.

- fe5dedc: The E2E id-leak scan flags a UUID inside a `kind="key"` `IdText`.
- fe5dedc: App chrome, navigation and accessibility.

  - Skip to content link, and every page has exactly one h1 (including the sign-in and onboarding screens, and an Access denied screen that replaces a whole page).
  - Sign-in, sign-up and onboarding render with minimal chrome (brand only); the header button says "Sign in".
  - No hook-order error on a deep link (RouteGuard remounts when the access API is swapped).
  - Command palette: one row per page, commands grouped under Actions, unique shortcuts, settings breadcrumbs use ">".
  - Settings search doubles as the page picker; the separate mobile picker is gone.
  - Sentence case in buttons and headings; dates use the shared formatters.

- fe5dedc: Pages and connection tests say in plain words what went wrong. Public status pages and public dashboards say that they are not available right now, without the reason. The SLO list and the delivery attempts load with the outline of a table instead of a spinner. The storage, telemetry and download tests no longer answer with system codes. The environment switch stays when the list of environments cannot be loaded, so you can still go back to all environments.

  `renderPlugin` lets only a signed-in persona read the raw text of an error, as the app does.

- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/test-dom-setup@1.0.0
  - @checkstack/ui@2.0.0
  - @checkstack/frontend-api@1.0.0
  - @checkstack/common@1.0.0

## 0.1.5

### Patch Changes

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

## 0.1.4

### Patch Changes

- c83d0d1: Register RTL cleanup at root scope so it applies to every frontend test file

  `setup.ts` registers `afterEach(cleanup)` at module scope. That is correct when
  the module is PRELOADED - a preload's hooks land at the process root and apply
  to every file in the run - which is how `core/ui/bunfig.toml` uses it.

  It silently does NOT work when a test file merely imports the setup. The module
  is evaluated once per process, so the hook is scoped to whichever file imported
  it FIRST; every later frontend file in that process runs with no cleanup at all
  and its renders accumulate in `document.body` for the rest of the run.

  The repo-root run is exactly that configuration. CI tests each workspace package
  with a root-cwd `bun test <files>`, which reads the root bunfig - and that
  preloaded only the backend file. Meanwhile
  `bun run --filter @checkstack/ui test` (package bunfig preloads the setup) and
  `bun run test` (`run-tests.ts` isolates `.tsx` files) both stayed green, so
  every path a developer normally runs masked it.

  Nothing fails at the leak site; the damage lands on an unrelated file whose
  query happens to match two elements. `Tabs.test.tsx` renders the same two tab
  labels five times and was first to collide, failing with "Found multiple
  elements with the role tab" only in the repo-root run while passing on its own -
  and blaming whichever file happened to leak into it.

  A new `root-preload.ts`, added to the root bunfig, registers the hook where it
  actually applies regardless of import order. Every test process in the repo
  loads it, so it must cost nothing without a DOM: the `document` check
  short-circuits BEFORE the dynamic import, so a backend process never pulls in
  react-dom or testing-library. Running alongside `setup.ts`'s own hook in
  package-scoped runs is harmless, since `cleanup()` is idempotent.

  This is the companion to the earlier idempotent-Happy-DOM-registration fix: that
  one made the direct-import path safe to LOAD, this one makes it actually clean
  up.

## 0.1.3

### Patch Changes

- 4568dcc: Make the frontend test setup's Happy DOM registration idempotent. A test file
  that imports `@checkstack/test-utils-frontend/setup` directly also runs under
  the root test runner (whose bunfig does not preload it), while package-scoped
  runs preload it via bunfig - so the DOM could be registered twice, which throws.
  The setup now registers only when no `document` global exists yet.

## 0.1.2

### Patch Changes

- 2e20792: Declare `sideEffects` (CSS-only) so bundlers can tree-shake these packages' barrel exports

  These packages now declare `"sideEffects": ["**/*.css"]` in their
  `package.json`. This lets a consuming bundle drop unused barrel re-exports
  instead of pulling a whole package's component graph when only one
  provider/hook is imported (e.g. importing `SessionProvider` no longer dragged an
  admin form). It is build metadata only - no runtime behavior change.

## 0.1.1

### Patch Changes

- fb705df: Upgrade React 18 to React 19 across the platform.

  **BREAKING (runtime frontend plugins):** React is shared as a Module Federation
  singleton, so the host now provides **React 19** to every runtime plugin.
  Frontend plugins built against React 18 must be rebuilt against React 19
  (`react` / `react-dom` `^19`). The scaffold templates and the host/plugin MF
  `requiredVersion` are updated to `^19`. `react` (and now `react-dom`) are pinned
  to a single version across the workspace via syncpack so the singleton can never
  skew (react and react-dom must match exactly).

  The React 19 removed-API surface was audited - the codebase used only no-arg
  `useRef()` (now `useRef<T | undefined>(undefined)`); no `ReactDOM.render`,
  legacy context, string refs, or function-component `defaultProps`. This also
  clears the `IMPORT_IS_UNDEFINED` build warnings for `React.use` /
  `React.useOptimistic` (react-router 7 feature-detection), which React 19 exports.

  The downstream `*-frontend` packages (and `@checkstack/infrastructure-common`)
  receive only the mechanical `react` dependency bump (`patch`); the framework
  packages carrying the shared-singleton change are bumped `minor`.

## 0.1.0

### Minor Changes

- 9dcc848: Align workspace dependency versions and migrate React Router to v7.

  BREAKING CHANGES (React Router v7): All frontend packages now depend on `react-router-dom@^7.16.0`. Previously the workspace declared four divergent ranges (`^6.20.0`, `^6.22.0`, `^7.1.1`, `^7.14.2`), which resolved both `react-router@6` and `react-router@7` into a single bundle. Everything is now unified on v7. The public imports the app uses (`BrowserRouter`, `Routes`, `Route`, `Link`, `NavLink`, `MemoryRouter`, `useNavigate`, `useParams`, `useSearchParams`, `useLocation`) are unchanged between v6 and v7, so no source rewrites were required - but any out-of-tree plugin still on react-router v6 should upgrade to v7 (see the React Router v6 -> v7 upgrade guide) to share the host's single router instance via the import map.

  Other unified ranges (no API change): `react` -> `^18.3.1`, the `@orpc/*` family (`contract`, `server`, `client`, `tanstack-query`, `openapi`, `zod`) -> `^1.14.4`, and `better-auth` -> `^1.6.13`.

  Removed the pre-rename `@orpc/react-query` leftover from `@checkstack/frontend-api`; its `createRouterUtils` / `RouterUtils` / `ProcedureUtils` now come from `@orpc/tanstack-query` (the package already in use).

  Stale in-range runtime deps pulled up to current published versions: `hono` `^4.12.23`, `@tanstack/react-query` (+devtools) `^5.100.14`, `date-fns` `^4.4.0`, `jose` `^6.2.3`, `tar` `^7.5.16`, `semver` `^7.8.1`, `@xyflow/react` `^12.11.0`.

## 0.0.5

### Patch Changes

- 50e5f5f: Runtime plugin system: install + uninstall plugins from npm, GitHub releases
  (including private GitHub Enterprise instances), or tarball uploads at
  runtime, with multi-package bundles, dependency-derived compatibility checks,
  multi-instance coordination via a Postgres artifact store, and
  single-coordinator destructive cleanup.

  Highlights:

  - New `PluginSource` discriminated union and `PluginInstaller` /
    `PluginInstallerRegistry` interfaces in `@checkstack/backend-api`. The
    GitHub variant accepts an optional `apiBaseUrl` so deployments backed by
    GitHub Enterprise can install from `https://ghe.example.com/api/v3`
    instead of `api.github.com`.
  - New `installPackageMetadataSchema` (Zod) in `@checkstack/common` validates
    every plugin's `package.json` at install time. Required fields: `name`,
    `version`, `description`, `author`, `license`, `checkstack.type`,
    `checkstack.pluginId`. Optional: `checkstack.bundle`,
    `checkstack.usageInstructions`, `checkstack.allowInstallScripts`.
  - New `pluginManagerContract` in `@checkstack/pluginmanager-common` with
    `list`, `previewInstall`, `install`, `previewUninstall`, `uninstall`, and
    `events` procedures.
  - New `@checkstack/pluginmanager-frontend` admin UI: installed-plugins list
    with per-row uninstall (typed-confirmation modal, schema/configs/cascade
    toggles), install page with NPM / Tarball Upload / GitHub Release tabs
    (Catalog tab disabled — coming soon), and an events page surfacing the
    install/uninstall audit log.
  - New `bunx @checkstack/scripts plugin-pack` CLI for plugin authors —
    per-package mode produces an npm-shaped tarball; `--bundle` mode produces
    an outer tarball containing every sibling declared in
    `package.json#checkstack.bundle`. Published to npm so external authors
    can `bunx` it directly without a workspace checkout.
  - Compatibility derived from `package.json#dependencies` ranges
    (`semver.satisfies` against the platform's loaded `@checkstack/*`
    versions) — no separate `compatibility` field.
  - Multi-instance: originator persists artifacts + `plugins` rows + broadcasts
    install/uninstall; receiving instances do in-process register/unregister
    only. Destructive ops (drop schema, delete plugin_configs, delete
    artifacts, delete `plugins` rows) run exactly once on the originator.
  - Fresh-instance bootstrap: `loadPlugins()` hydrates any
    `is_uninstallable=true` plugin missing from `node_modules` from the
    artifact store before normal Phase 1 register.
  - New schema: `plugin_artifacts` (tarball storage), `plugin_install_events`
    (audit/error log). `plugins` extended with `version`, `metadata`,
    `source`, `bundle_id`, `is_primary`. Local plugin sync now writes
    `version` from each plugin's `package.json` so the admin UI shows real
    versions instead of `—`.
  - Tarball-upload endpoint (`POST /api/pluginmanager/upload-tarball`) for
    the install UI; access-gated by `pluginmanager.plugin.manage`.
  - Plugin Manager menu link added to the user menu (main grid, alongside
    Profile / Notification Settings / etc.).

  Cross-cutting changes:

  - Backend request/response logging now flows through `rootLogger` (winston)
    instead of `hono/logger`. 5xx responses include the response body inline
    so swallowed early-return errors are visible in the log.
  - The `/api/:pluginId/*` dispatcher now logs which core service is missing
    or which `pluginId` had no metadata when it 500s.
  - New `registerCorePluginMetadata` on `PluginManager` for core routers
    (like the plugin manager itself) that need their metadata visible to the
    RPC dispatcher without going through the full plugin lifecycle.
  - ESLint: `unicorn/no-null` is now disabled globally. Drizzle distinguishes
    between `null` (writes a real SQL NULL) and `undefined` (skip the column
    on insert), so treating them as interchangeable produced latent bugs at
    the persistence boundary. The bulk of the patch-bumped packages above
    reflect lint-fix touches that landed when this rule was relaxed.
  - Workspace-wide license normalization to `Elastic-2.0` (matches
    `LICENSE.md`). Every `package.json` in the workspace now declares the
    same SPDX identifier; the patch bumps capture this.

  Plugin packages (every `plugins/*`): added a `pack` npm script
  (`bunx @checkstack/scripts plugin-pack`), mirrored each plugin's
  `pluginId` from `plugin-metadata.ts` into `package.json#checkstack.pluginId`
  so install-time validation passes, stubbed any missing required metadata
  fields (`description`, `author`, `license`), and added
  `checkstack.bundle` to multi-package plugin primaries (telegram, rcon, ssh,
  jira, queue-bullmq, queue-memory, cache-memory).

  Breaking changes:

  - The legacy single-method `PluginInstaller` interface (`install(packageName)`)
    is removed. Callers must use `coreServices.pluginInstallerRegistry`.
  - The old `pluginAdminContract` and `createPluginAdminRouter` are removed.
    Replaced by `pluginManagerContract` in `@checkstack/pluginmanager-common`
    and `createPluginManagerRouter` in `core/backend`.
  - `@checkstack/test-utils-backend` no longer exports
    `createMockPluginInstaller` / `MockPluginInstaller` (the legacy interface
    it shimmed is gone).

  Note: bumps are limited to `minor` (for packages with new public API
  surface) and `patch` (for downstream consumers, license normalization,
  and lint fixes). No `major` bumps despite the `PluginInstaller` removal —
  the legacy interface had no third-party consumers in the wild before this
  runtime plugin system landed, and the contract surface is the same shape
  modulo the rename.

## 0.0.4

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.

## 0.0.3

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
