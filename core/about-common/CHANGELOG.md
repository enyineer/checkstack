# @checkstack/about-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/frontend-api@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: Settings links open what they name. A secret has the address `/settings/secrets/secret/<name>` and an integration provider `/settings/integrations/provider/<id>`, so a secret called "storage" and the Storage section no longer hide each other. "About this installation" has the tabs About, Updates and Usage reports, and Backstage is one page with the tabs Setup and Links. Every old address redirects, with its query and hash, so links in sent notifications and bookmarks keep working. Nothing has to be done after the upgrade.

  Pages with the same name got different ones: "Notification settings", "Automation settings", "Health check settings" and "Problem settings" are the settings pages.

  BREAKING CHANGES:

  - The route parameters of the secret and provider pages keep their names, but the paths changed. Build links with `resolveRoute`.
  - The Updates and Usage reporting settings pages are sections of `aboutSettingsPage`. The two Backstage settings pages are one, with the sections `setup` and `links`.
  - A settings page whose own route would hide one of its sections is refused by `bun run check:ia`, which names the route and the section.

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

- fe5dedc: Information architecture as data: flat-noun URLs, IA placement on every route,
  and permanent client-side redirects from the old URLs.

  - `createRoutes(pluginId, routes, { mount })` accepts `RouteSpec` entries
    (`{ path, ia, legacy }`). Every `RouteDefinition` now carries `fullPath`
    (the mounted path), `ia` and `legacy`; `resolveRoute` returns `fullPath`.
    New `mergeRoutes`, `IaNodes`, `IA_LEVEL1`, `IA_SETTINGS`,
    `IA_SETTINGS_SECTIONS` and `RESERVED_MOUNTS` in `@checkstack/common`.
  - The plugin registry builds the IA tree, throws a `RouteConflictError` on
    duplicate paths or shadowing legacy paths, and registers a `replace`
    redirect (query and hash preserved) for every legacy path and every
    `FrontendPlugin.redirects` entry.
  - The sidebar groups entries by IA node (Systems, Monitors, Incidents,
    Explore, Automations, Settings: Personal / Organization / Platform) and
    highlights the nearest listed IA ancestor of the current page.
  - New `bun run check:ia` audit (also in CI) and `.claude/rules/ia-placement.md`.
  - Read-only users can open the health-check index (`/health-checks`).
  - Stream plugins and the notification OAuth callback resolve their URLs from
    route definitions instead of hard-coded paths.

  BREAKING CHANGES:

  - Most app URLs moved. Examples: `/catalog/` -> `/systems`,
    `/catalog/system/:id` -> `/systems/:id`, `/healthcheck/config` ->
    `/health-checks`, `/incident/` -> `/incidents`, `/slo/` -> `/slos`,
    `/automation/` -> `/automations`, `/ai/chat` -> `/assistant`,
    `/auth/settings` -> `/settings/access`, `/notification/settings` ->
    `/settings/notifications`, `/logstream/` -> `/signals/logs/streams`, and
    every admin page under `/settings/<page>`. Old URLs redirect, but code that
    compares `location.pathname` against hard-coded old paths must switch to
    `resolveRoute`.
  - `NavEntry` lost `group`, `label` and `order`; placement comes from
    `RouteSpec.ia`. `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT` were
    removed and `NavGroups` is deprecated. A built plugin that still sets
    `nav.group` is mapped to an IA node at runtime with a warning.
  - `PluginRoute.title` and `PluginRoute.standalone` are deprecated (use
    `ia.label` and `chrome: "none"`).
  - `createRoutes` throws when a plugin mounts outside its default
    `/<pluginId>` or a reserved noun listed for it.
  - `@checkstack/queue-common`: `queueRoutes.routes.config` is removed. The queue
    page is `queueRoutes.routes.settings` / `settingsSection`
    (`/settings/queue-and-cache`, `/settings/queue-and-cache/:section`); the old
    `/infrastructure/config?tab=*` URLs redirect.
  - `about-frontend` and `api-docs-frontend` routes moved to
    `@checkstack/about-common` / `@checkstack/api-docs-common` (the frontend
    re-exports are deprecated).
  - The plugin scaffold template places new plugins under Settings: Platform.

  See the "Migrating a plugin to IA routes" developer guide page.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: Migrate frontend plugins to scoped, branded extensions, the `tour` and `mentions` fields and slot-based registration; per-row slots declare a `contextKey`. Extension ids are unchanged except the status page tour contribution (`statuspage.tour`, non-persisted).
- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: Installing, upgrading and uninstalling a plugin says beforehand what changes, in words:

  - The dialog names the plugin by its display name and says what it brings, that it can read and change all data, which version it replaces and that no restart is needed. You type the display name to confirm.
  - A plugin that cannot work here is refused with the reason. Before, the confirm button stayed active although the install had to fail.
  - Uninstalling names every plugin that stops working too, and says what happens to the data.
  - Problems are sentences. What the server reported is behind "Details".
  - The Plugins page shows the plugins you installed first and folds the built-in ones. Built-in plugins show the Checkstack release, installed ones the version of their server package, the same on the About page.

  BREAKING CHANGES:

  - `groupPackagesByFeature` takes `titles` and `releaseVersion`, and a `PluginFeature` has `installedByYou` and an optional `version`.
  - `pluginOriginLabel` is removed. Use `installedByYou`.
  - `pluginmanager.list` also returns `releaseVersion`, and both previews return `titles` (display names by package name).
  - `GET /api/about` returns `releaseVersion` and `plugins` (`title`, `version`, `installed`). `coreVersion` and package names are gone.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/frontend-api@1.0.0
  - @checkstack/common@1.0.0

## 0.3.14

### Patch Changes

- Updated dependencies [4df3788]
- Updated dependencies [f47e471]
  - @checkstack/frontend-api@0.20.0

## 0.3.13

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
  - @checkstack/common@0.25.0
  - @checkstack/frontend-api@0.19.2

## 0.3.12

### Patch Changes

- Updated dependencies [adeafe0]
  - @checkstack/common@0.24.1
  - @checkstack/frontend-api@0.19.1

## 0.3.11

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/frontend-api@0.19.0

## 0.3.10

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/frontend-api@0.18.0

## 0.3.9

### Patch Changes

- Updated dependencies [be74b01]
  - @checkstack/frontend-api@0.17.0

## 0.3.8

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/frontend-api@0.16.1
  - @checkstack/common@0.23.0

## 0.3.7

### Patch Changes

- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
  - @checkstack/frontend-api@0.16.0
  - @checkstack/common@0.22.0

## 0.3.6

### Patch Changes

- Updated dependencies [5e704cd]
  - @checkstack/frontend-api@0.15.0

## 0.3.5

### Patch Changes

- Updated dependencies [b80160a]
  - @checkstack/frontend-api@0.14.2

## 0.3.4

### Patch Changes

- Updated dependencies [43e4484]
  - @checkstack/frontend-api@0.14.1

## 0.3.3

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.14.0

## 0.3.2

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/frontend-api@0.13.2

## 0.3.1

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0
  - @checkstack/frontend-api@0.13.1

## 0.3.0

### Minor Changes

- 3047ed2: Move the assistant's saved memories into a permission-gated Sheet opened from the
  About page, and drop the oversized always-open memory card.

  - `@checkstack/about-common` now exports a new `AboutSectionsSlot` render slot
    (with an optional `priority` metadata, like `DashboardSlot`). Plugins
    contribute self-contained, self-gating section cards to the platform About
    page without the general About page depending on any specific plugin.
  - `@checkstack/about-frontend` renders `AboutSectionsSlot` on the "About
    Checkstack" page.
  - `@checkstack/ai-frontend` contributes a compact "Assistant memory" section with
    a **Memories** button that opens a Sheet listing every memory the caller can
    see (their preferences plus `system` memories for systems they can read). The
    section is hidden entirely, and fires no `listMemories` request, for users
    without `ai.memory.read`.

  BREAKING CHANGE (behavior): the per-system "Assistant memory" card previously
  shown on a catalog system's detail page (the `SystemDetailsSlot` contribution) is
  removed. Memories are still viewable and prunable from the About-page Sheet and
  the existing "Assistant memory" workspace page; in-context per-system viewing on
  the system detail page is no longer available. This also supersedes the earlier
  patch that gated that card on `ai.memory.read` (the card no longer exists).

### Patch Changes

- Updated dependencies [d9f4654]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [259b93c]
- Updated dependencies [0d912a3]
  - @checkstack/frontend-api@0.13.0
  - @checkstack/common@0.19.0

## 0.2.15

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0

## 0.2.14

### Patch Changes

- 2e20792: Declare `sideEffects` (CSS-only) so bundlers can tree-shake these packages' barrel exports

  These packages now declare `"sideEffects": ["**/*.css"]` in their
  `package.json`. This lets a consuming bundle drop unused barrel re-exports
  instead of pulling a whole package's component graph when only one
  provider/hook is imported (e.g. importing `SessionProvider` no longer dragged an
  admin form). It is build metadata only - no runtime behavior change.

  - @checkstack/common@0.17.0

## 0.2.13

### Patch Changes

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/common@0.17.0

## 0.2.12

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/common@0.16.0

## 0.2.11

### Patch Changes

- Updated dependencies [56e7c75]
  - @checkstack/common@0.15.0

## 0.2.10

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1

## 0.2.9

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0

## 0.2.8

### Patch Changes

- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/common@0.13.0

## 0.2.7

### Patch Changes

- Updated dependencies [6d52276]
  - @checkstack/common@0.12.0

## 0.2.6

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0

## 0.2.5

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0

## 0.2.4

### Patch Changes

- Updated dependencies [42abfff]
  - @checkstack/common@0.9.0

## 0.2.3

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/common@0.8.0

## 0.2.2

### Patch Changes

- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0

## 0.2.1

### Patch Changes

- Updated dependencies [d1a2796]
  - @checkstack/common@0.6.5

## 0.2.0

### Minor Changes

- 3589199: Add About page with platform information, license, contact details, and version information

  - New `about-common` package with plugin metadata
  - New `about-frontend` package with the About page and user menu item
  - New `/api/about` backend endpoint exposing core version and loaded plugin versions
  - Accessible via "About Checkstack" in the user menu dropdown
