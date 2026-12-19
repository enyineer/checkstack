# WP5b stream DCTU (dashboards, command, usage-reporting, tips)

## Changed APIs (old -> new)
- command: contract moved to new `@checkstack/command-backend-api` (`searchProviderExtensionPoint`, `CommandDefinition`, `SearchProviderDefinition` (was `BackendSearchProvider`), `ProviderSearchResult`, `SearchContext`, `createFilterAccessibleIds`/`FilterAccessibleIds`). `register({ provider })` -> `register({ providers: [...] })` (several per plugin, duplicate throws naming both plugins). `search(query, ctx)` -> `search({ query, context: { principal, locale, limit, signal, userAccessRules, filterAccessibleIds } })`, results gain `score`. `title/subtitle/category/name` are `Text`; `COMMAND_CATEGORY` is a `Text` message ref (command-common). Result `requiredAccessRules` are `AccessRule[]`, served unchanged (no prefix mangling; another plugin's rule allowed). Dotted result id must be in the plugin namespace or in the provider's declared `aliasNamespaces`. Provider registry is `createCommandRegistry()` created per plugin instance in `register(env)` (no module-global Map). command-backend exports only its default plugin.
- usage-reporting: contract moved to `@checkstack/usage-reporting-backend-api`. Metrics: `label`, `description` (Text), `unit?`, `level?` (size default `basic`, gauge/counter `usage`), `labels?` allow-list (list or RegExp) on gauge/counter, `size.key` -> `name`, `collect({ signal })` (10 s timeout). `getStatus.contributedMetrics` added; listed in the report preview (`ContributedMetricsList`). Registry keeps consent descriptions per metric, removed on uninstall.
- tips: `tourChapterExtensionPoint` moved to `@checkstack/tips-backend-api`. `TourContribution` is branded: `defineTourContribution` is the only constructor. `defineTourChapter({ after?, before? })` anchors; `orderChapters` shared by backend registry and tips-frontend.
- dashboards: `register(block)` -> explicit `kind: "dataSource" | "widget"` (+ optional `aliasNamespaces`), no `"dataSourceId" in block` sniffing. New `defineDashboardWidgetSpec` (qualifies `<pluginId>.<id>`); ids verified against the REGISTERING plugin by the owned registries (a spec built with another plugin's metadata fails at registration). `category/docsUrl/since` added to specs. X5: `queryVersion` + `queryMigrations` on `DashboardDataSourceSpec`, `optionsVersion` + `optionsMigrations` on visualization specs/metadata; version stored inside the document under reserved `$v` (unstamped = v1), `migrateStoredDocument`/`stampDocumentVersion`/`assertDocumentVersioning` in dashboards-common; applied in the browser (slot parse, visualization render in DashboardPanel and wall view), wall-view reader, snapshot-reader erasure and AI draft validation; backend stamps unversioned incoming queries/builtin options on create/update (`stampPanelDocuments`). X8(6): `DashboardTemplatePanelsSlot` (dashboards owns template shells, healthcheck-frontend and slo-frontend contribute panels); AI building-blocks example panel derived from the first registered timeseries data source.
- Contributors: ~39 packages switched imports/package.json to the `-api` packages and the new metric/block shapes (maintenance and announcement use `defineDashboardWidgetSpec`).

## Migrations / populated DB
None needed, verified by reading the code, not guessed:
- Dashboard widget ids are slot extension ids (`maintenance.dashboard.upcoming`, `announcement.dashboard.cards`, core `dashboard.*` under a declared alias) and data source ids are `<pluginId>.<id>` from `defineDashboardDataSourceSpec`: every persisted id was already qualified, so `qualifyIdsSql` has nothing to rewrite. Guard test below pins the registry verification.
- Versioned documents are additive: stored panels without `$v` read as version 1 and keep working unchanged (all current specs are v1). No SQL.

## Guards / tests
- `scripts/wp5b-dctu-contracts.test.ts`: nobody imports/depends on command-backend, usage-reporting-backend, tips-backend; dashboards sources name no healthcheck.*/slo.* data source ids; dispatch on `block.kind` (no sniffing); no module-scope registry in command/usage.
- `scripts/registry-owned.test.ts` exempt list extended for the three new api packages (registries stay in the paired backend).
- New/updated tests: command registry (several providers, instance ownership, uninstall, alias namespace, rule objects unchanged, Text), usage extension-point (levels, labels, descriptions, uninstall), tips orderChapters/brand/anchor registry, dashboards versioned-document + widget spec + stampPanelDocuments, dashboards-frontend templates (contributed panels).

## Docs
command-palette.md, usage-reporting.md, frontend/dashboards.md, backend/dashboard-wall-snapshots.md, frontend/tour-chapters.md, frontend/tips.md, frontend/settings.md, reference/how-to-contribute.md. The generated extension catalog and docs index were NOT regenerated (parent runs `generate:extension-catalog` and `generate:docs-index`).

## Changesets
`.changeset/wp5b-dctu-contracts.md` (major with BREAKING CHANGES list for the owned packages, patch for contributors). Export snapshots regenerated with `generate:export-snapshots`. No api-snapshot exists for these contracts; `check-api-stability` flags only other packages.

## Considered and accepted
- C3 `SearchResult.type` stays the closed `entity|command|setting`: the palette UI renders three distinct behaviours (navigate entity, run command, deep-link setting); `category` and `iconName` are the open dimensions. A fourth type needs frontend behaviour anyway.
- C5: `settings-registry.ts` (descriptor index for settings pages) stays module state in command-backend: it is rebuilt from code on every boot, holds no source of truth, is only reachable from this package (nothing exports it any more) and is removed per plugin on uninstall. The provider registry (the contributed, duplicate-prone one) is instance-owned.
- D1 `produces: DataFrameKind[]` and `requiredCapabilities` free strings: the frame kinds are a closed rendering vocabulary owned by dashboards; capability ids are checked by `check:capabilities`/public access gaps. Not changed.
- TI1 `since: string` free text stays (documentation only).
- U3 third-party plugin folding by first-party id list stays (privacy by design).

## Not done
- Nothing from the assigned list. Left to the parent: `bun run generate:extension-catalog`, `bun run generate:docs-index`, docs-index patch changeset for ai-backend. Unrelated errors seen in other streams' packages (triage-backend exports, oncall surface exception, catalog->triage imports, problems/triage -> catalog-backend-api direction) are not caused by this stream.
