---
"@checkstack/about-common": major
"@checkstack/about-frontend": major
"@checkstack/ai-frontend": major
"@checkstack/announcement-frontend": major
"@checkstack/anomaly-frontend": major
"@checkstack/auth-frontend": major
"@checkstack/automation-frontend": major
"@checkstack/catalog-frontend": major
"@checkstack/command-frontend": major
"@checkstack/common": major
"@checkstack/dashboard-frontend": major
"@checkstack/dashboards-frontend": major
"@checkstack/dependency-frontend": major
"@checkstack/frontend": major
"@checkstack/frontend-api": major
"@checkstack/gitops-frontend": major
"@checkstack/healthcheck-frontend": major
"@checkstack/incident-frontend": major
"@checkstack/logstream-frontend": major
"@checkstack/maintenance-frontend": major
"@checkstack/metricstream-frontend": major
"@checkstack/navigation-frontend": major
"@checkstack/notification-frontend": major
"@checkstack/oncall-frontend": major
"@checkstack/problems-frontend": major
"@checkstack/slo-frontend": major
"@checkstack/status-page-frontend": major
"@checkstack/telemetry-frontend": major
"@checkstack/test-utils-frontend": major
"@checkstack/theme-frontend": major
"@checkstack/tips-common": major
"@checkstack/tips-frontend": major
"@checkstack/tracestream-frontend": major
"@checkstack/triage-frontend": major
"@checkstack/updates-frontend": major
"@checkstack/usage-reporting-frontend": major
---

Frontend extension surface frozen for 1.0 (WP7 of the extensibility work).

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
