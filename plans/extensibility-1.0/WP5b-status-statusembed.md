# WP5b status: status-page + embed stream

## Changed APIs (old -> new)
- New `@checkstack/status-page-backend-api`: `defineWidgetType`, `statusWidgetTypeExtensionPoint`, `WidgetTypeDefinition`, `WidgetResolveContext`, `BoundResource`, `NO_WIDGET_BINDING`, `WidgetSubscriptionCategory`, `statusPageHooks` (moved out of status-page-backend; no re-export). Registry impl (`createWidgetTypeRegistry`, `RegisteredWidgetType`) stays in status-page-backend, `register({ definition, pluginMetadata })`.
- New `@checkstack/embed-backend-api`: `defineEmbedWidget`, `widgetExtensionPoint`, `entityLinkProviderExtensionPoint`, provider/widget types, `chunkIds`. Registry impls stay in embed-backend, `register({ registration, plugin })`.
- S1: `binding` open string; `subscriptionCategory` is `{ id, label: Text, defaultEnabled? }` (qualified `<pluginId>.<id>`, notification -> category by source plugin id, no map); `description` Text; `mentionType` + new `detailKind` echoed by `resolvePublicMentions` (frontend `toDetailKind` removed, `BuildDetailHref` takes `kind: string`); `rendererRemote` validated as npm package name; `idNamespace` only for `WIDGET_ID_NAMESPACE_ALIASES` (status-page-common).
- S2/X2: duplicate widget throws naming both plugins (already via `createOwnedRegistry`, kept + tested). S3: `cache({ key, loader })`, context gains `locale`, `now`, `signal`. S4/X5: `dtoVersion` (default 1) on the widget, carried by every resolved block (`ResolvedBlock.dtoVersion`).
- X8(4): `system-gate.ts` has no literal; `statusPageParentResource` (status-page-common) is the single declaration used by `registerResource.inherits`, the audience sink and the gate (parameterised). Closed `WidgetBindingKind`, closed `SubscriptionCategory`, public-mentions map removed. `PublishedStatusPage.subscriptionCategories` and `WidgetTypeDescriptor.subscriptionCategory` feed the public subscribe form and the admin list labels.
- Embed E1: `title`/`description` Text; `dataSource` optional, `procedure` validated as qualified id and as owned by the contributing plugin. E2: context `locale`, `signal`, `principal`. E3: `dtoVersion` on widget and `WidgetDataEnvelope`. E4: `EntityLinkResolution.subjects` (`{type,id,name?,bound,readable}`), async `openUrl({ subject })`, provider id qualified by the registry ("prefix").
- X3b: embed widget id verified against the calling plugin (test), statuspage namespace alias list, embed procedure provenance.
- Contributors migrated mechanically: incident, maintenance, announcement, healthcheck, catalog, slo, problems, anomaly, dashboards, backstage-backend (imports, `ctx.cache`, category objects, `detailKind`, embed context in tests).

## Migrations
- status-page-backend `0010_qualify_subscription_categories` (custom SQL): `status_page_subscribers.categories` text[] rewritten `incident|maintenance|health` -> `incident.incident|maintenance.maintenance|healthcheck.health`, order kept, NULL/unknown untouched, idempotent. Populated-DB check: `src/qualify-categories-migration.it.test.ts` (populated table, then re-run) against a throwaway postgres:16, plus the existing subscriber IT suite (25 tests green).
- Widget ids persisted in page layouts are already `<namespace>.<id>` (alias `statuspage.*` kept on purpose); embed has no tables (surface toggles store qualified widget ids already). No other data change.

## Guards / tests
- `scripts/status-page-embed-no-domain-literals.test.ts` (catalog types only in the declared files, no closed category/binding/mention map).
- Registry tests: alias squat, foreign namespace, rendererRemote, category qualification/dedupe, source->category mapping, embed spoof/procedure provenance/optional dataSource; mention `detailKind`; subscription clamp; migration IT.
- `scripts/registry-owned.test.ts` EXEMPT entries for both new api packages.
- Ran: `bun run test` on status-page-*, embed-*, backstage-backend, contributor widget tests; lint (eslint) clean on all touched packages; export snapshots regenerated for my packages (script limited to them).

## Docs
`architecture/status-pages.md`, `integrations/backstage-interface.md`, `frontend/mentions.md`, extension-catalog `status-page.md` / `embed.md` import lines and `how-to-contribute.md` row (hand-patched: `generate:extension-catalog` is blocked by missing JSDoc in command-backend-api / dashboards-common owned by other streams; the lead regenerates it). docs-index NOT regenerated (per rules).

## Changesets
`.changeset/wp5b-statusembed-contract.md` (BREAKING CHANGES list).

## Considered and accepted
- Embed `WIDGET_SURFACES` (entity-section|entity-card|home) and `scope` (viewer|instance) stay closed: each surface has an admin toggle and a host-side renderer and `home`/`instance` carry platform access semantics; a third-party value would have no behaviour. Adding a value later is additive.
- `statusPageParentResource` keeps the `catalog.system` strings in ONE declaration in status-page-common: `registerResource({ inherits })` must name the parent at register() time, before any contributor loads, and the dependency rule forbids importing catalog-common. Everything else reads the declaration.
- `category` stays a plain string: it is the registry-wide grouping key of `RegistryDefinition.category`.
- `dtoVersion` instead of `Versioned` for `dtoSchema`: the DTO is computed, not persisted, so there is nothing to migrate; consumers need the version, which is carried.
- Public detail pages for incident/maintenance are routes owned by the status-page frontend (`DETAIL_ROUTES` keyed by declared `detailKind`); a new kind is an additive route entry.
- `core/frontend/src/public-app.tsx` still lists the incident/maintenance detail routes (outside my scope, shell composition root).
- Widget config schemas for health/incident widgets still live in status-page-common (`widget-types.ts`, uses `catalog.*` resource pickers); moving them is outside this finding set.

## Not done
- system-deletion seams (`statusPageSystemDeletionExtensionPoint`, `provideSystemDeletions`) untouched on purpose (WP5a).
- Workspace `bun run typecheck`: my packages have 0 errors; remaining errors are other streams' in-flight work (e.g. `plugins/backstage-frontend` gitops `displayName`, healthcheck automations tests, incident automations).
