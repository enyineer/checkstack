# Extensibility audit C: frontend extension surface + scaffolder/tooling (read-only)

Worktree: .claude/worktrees/checkstack-design-navigation-2c2c1a. Paths below are repo-relative. "Post-1.0 breaking?" = would fixing AFTER 1.0 break plugin authors.
Severity: H = fix before 1.0 (contract or real bug), M = should fix before 1.0, L = polish / can wait.

## A. Cross-cutting contract findings (highest value)

H1. No signature-level guard of the plugin-facing TS surface.
- `scripts/generate-export-snapshots.ts` + `exports-snapshot.json` record only exported NAME -> KIND (const/interface/type/function/class). `generate:export-snapshots:check` (pr-checks.yml:197-200) only checks "committed == regenerated"; there is no `--base origin/main` comparison like `check-api-stability`. So: removing/renaming an export is fixed by re-running the generator; changing a slot context/metadata field, a `createFrontendPlugin` option, a `define*` helper input, `FieldRendererProps`, `SlotDefinition`, etc. is invisible to every guard.
- api-versioning.md:12-22 promises "Slots: ids and context type", "Extension points: shape", "*-common exports", but only RPC contracts (api-snapshots) and route ids/paths (route-stability.test.ts, fixtures/route-baseline.json) and extension ids (frontend-extension-ids.test.ts) are enforced mechanically.
- Fix: (a) add a base-compare to export snapshots (fail on removed export or kind change vs origin/main); (b) add a type-level surface snapshot (api-extractor style .d.ts rollup of frontend-api, backend-api, common, ui public props, every *-common slot/extension-point type) compared against base; or (c) a `plugin-api-conformance` fixture package that compiles one representative filler per slot and one per define* helper (tsgo -b in CI).
- Post-1.0 breaking? No (adding a guard is non-breaking), but every break slipping in before it exists is silent.

H2. Slot ids, field-kind ids, options-resolver ids, message keys are persisted/plugin-facing contract but not snapshotted.
- `scripts/fixtures/frontend-extension-ids.json` lists only extension ids that FIRST-PARTY plugins register, keyed by slot id. A slot with no first-party filler (ShellRightPanelSlot, IaLandingStatSlot, PaletteResultsSlot, ...) is not covered; a slot RENAME with its fillers moved in the same PR just updates the fixture. No snapshot of: slot ids + context/metadata shape, `FieldKind.id` (core/common/src/field.ts:147 defineFieldKind), `OptionsResolverRef.id`, `defineMessages` keys (core/common/src/text.ts:40: "A translation catalog is keyed by it", no guard), `x-*` JSON-schema hint names (contract between plugin schemas and DynamicForm).
- Fix: add `scripts/fixtures/slot-ids.json` (every createSlot id + owning package) and message-key / field-kind / resolver-id snapshots with a base-compare, same pattern as registry-id-stability.snapshot.json.
- Post-1.0 breaking? No to add the guard; renaming any of these later = yes.

H3. Slot id naming is inconsistent and now permanent.
- `plugin.about.sections` (core/about-common/src/slots.ts:28), `plugin.auth.team-detail.sections` (core/auth-frontend/src/slots.ts:21), `plugin.catalog.*`, `plugin.healthcheck.*`, `plugin.incident.details`, `plugin.maintenance.details`, `plugin.telemetry.*`, `plugin.tracestream.*`, `plugin.logstream.*` vs `healthcheck.diagram`, `healthcheck.editor.section`, `dashboards.dataSource`/`dashboards.visualization` (camelCase), `statuspage.widgetRenderer`, `triage.home.groupActions` (camelCase), `problems.evidence`, `automation.entity-links`, `notification.subject-kind`, `forms.field-renderer`, bare `dashboard` (core/frontend-api/src/slots.ts:155), `core.layout.navbar.user-menu.items`, `core.shell.*`, `core.home.*`. Doc recommends "plugin-name.area.purpose" (extension-points.md:~516). Two prefixes (`plugin.` / none), mixed kebab/camel, one bare word.
- Why it matters: slot ids are the key of the registry (`plugin-registry.ts` extensions Map) and documented stable (api-versioning.md:20). Renaming = every third-party filler silently stops rendering (no compile error: the id is a runtime string inside the slot const, but a plugin built against the old `*-common` carries the old id).
- Fix: decide a convention now and rename first-party ids in one PR before 1.0 (or accept and document; the ids cannot change after).
- Post-1.0 breaking? YES (silent runtime breakage for already-built remotes).

H4. Adding metadata to a slot that has none is a BREAKING change; many slots have none.
- `SlotExtensionInput` (core/frontend-api/src/plugin.ts:100-106) REQUIRES `metadata` as soon as `SlotMetadata<TSlot>` is non-undefined, even if every field is optional. Slots with no metadata today (so no ordering/label/gate): HomeAttentionInsertSlot (slots.ts:219), HomeVerdictWarningSlot (:222), HomeTopSlot (:290), TopBarSearchSlot (:253), BreadcrumbActionsSlot (:498), PaletteResultsSlot (:490), AppStatusSlot (:241), ShellHeadlessSlot (:250), CatalogSystemActionsSlot, CatalogGroupRowSlot, CatalogSystemBulkActionsSlot, SystemStateBadgesSlot, CatalogBrowse*Slot, IncidentDetailsSlot, MaintenanceDetailsSlot, RunDetailExtrasSlot, HealthCheckConfigDetailsSlot, HealthCheckDiagramSlot, ProblemActionsSlot, TriageSummary/OwnerAssign/GroupActions/GroupDetail slots, WallLinkEnvironmentPickerSlot, TeamDetailSectionsSlot, StreamSystemLinksSlot, TraceCorrelationsSlot, LogEventDetailSlot, SettingsShellSlot, AutomationEntityLinkSlot (has metadata, label only).
- Ordering of metadata-less slots = registration order = import-completion order (core/frontend/src/plugin-loader.ts `Promise.all` over dynamic imports, then remote plugins serially), i.e. nondeterministic across loads. ExtensionSlot (components/ExtensionSlot.tsx:149-158) sorts only by an untyped `metadata.priority`.
- Fix before 1.0: give every multi-filler slot a metadata type now, with `priority?: number` (optional) AND make `SlotExtensionInput` treat an all-optional metadata as optional (`{} extends SlotMetadata<TSlot>` => metadata optional). Then adding optional fields later is non-breaking. Add a deterministic tiebreak (extension id) in ExtensionSlot/useSlotExtensions.
- Post-1.0 breaking? YES for the "add metadata later" path (every existing filler stops compiling); NO if the optional-metadata rule is added first.

H5. Ordering vocabulary is inconsistent: `priority` (DashboardSlot, UserMenuItemsSlot, TopBarActionsSlot, SidebarTopBandSlot, AboutSectionsSlot) vs `order` (HomeSectionMetadata:slots.ts:~172, SystemTabs/Actions/SettingsSections/RailSections in catalog-common/src/system-tabs.ts:144,194,224,257,288,294, WallLinkView triage-common/src/slots.ts:132, SignalsExplorerTab telemetry-common/src/signals-explorer.ts:305, DashboardVisualization `order`) vs `rank` (FieldRendererMetadata, form-slots.ts:~55, higher wins). ExtensionSlot honors only `priority`; `order` slots depend on each consumer re-sorting. Direction differs too (rank: higher wins; priority/order: lower first).
- Fix: one name (`order`, lower first) + shared `SlotOrdering` mixin type; rank stays only as an override semantic and is renamed `precedence`.
- Post-1.0 breaking? YES (field rename in metadata types).

H6. Eager `component` extensions have no error boundary.
- core/frontend-api/src/components/ExtensionSlot.tsx (`ExtensionComponent`, `extension.component` branch) renders `<Component {...props} />` directly; only `load` goes through `getLazyContribution` + PluginErrorBoundary (LazyContribution.tsx:17-76). A third-party filler on TopBarActionsSlot / UserMenuItemsSlot / ShellHeadlessSlot / HomeSectionSlot that throws unmounts the host subtree (no boundary unless an ancestor has one).
- Fix: wrap eager components in the same per-plugin boundary. Post-1.0 breaking? No.

H7. Extension ids are not validated for uniqueness; unregister removes foreign extensions.
- plugin-registry.ts register() (lines ~263-275) appends without checking `extension.id` duplicates per slot (ExtensionSlot uses `key={ext.id}`); `unregister` filters by `e.id !== extension.id` only (line ~354), so unregistering plugin A drops plugin B's extension with the same id. `extensionScope` (plugin.ts:224-262) prefixes with the plugin id, but `defineStatusWidgetEditorPart({ id })` (status-page-common/src/slots.ts:~265), `defineProblemEvidenceRenderer` (id `problems.evidence.<kindId>`, problems-common/src/slots.ts:60: NOT prefixed by the contributing plugin) and `createSlotExtension` accept raw ids.
- Fix: registry throws (or warns+namespaces) on duplicate `slot.id + extension.id`; unregister by (pluginId, slotId, id) via the plugin's own extension list (already available: `plugin.extensions`); require id prefix == pluginId for non-first-party.
- Post-1.0 breaking? No (stricter validation only rejects broken plugins); first-party already unique.

H8. Foundation layer depends on a domain package, unguarded.
- core/backend-api/package.json:30 depends on `@checkstack/healthcheck-common` (src/aggregated-result.ts:11 `healthResultRegistry`), and backend-api hosts the health-check strategy/collector contracts (`healthCheckStrategyExtensionPoint` src/health-check.ts:240, `HealthCheckStrategy` :104, collector-registry.ts, collector-strategy.ts) plus notification strategy definitions (define-notification-strategy.ts). `core/healthcheck-backend-api` exists but holds only hooks/entity ids (src/index.ts).
- Why unguarded: `pluginStem` (dependency-direction.logic.ts:~125) returns undefined for `@checkstack/backend-api`, so findDependencyDirectionViolations ignores it. I confirmed with a probe (see section D, G1).
- Impact: every healthcheck strategy plugin (15 first-party + all third-party) imports the extension point from the FOUNDATION package; the foundation can never drop healthcheck-common.
- Fix before 1.0: move HealthCheckStrategy/Collector contracts + extension points into `healthcheck-backend-api`; make backend-api not depend on healthcheck-common; then add `foundation` list to the guard.
- Post-1.0 breaking? YES unless backend-api keeps re-exporting forever (which keeps the violation).

H9. Scaffolded `common` and `plugin` templates declare zod ^3 while the platform is zod ^4.
- core/scripts/src/templates/common/package.json.hbs:26 and templates/plugin/package.json.hbs:42 `"zod": "^3.23.0"`; core/common/package.json:19 `^4.0.0`, backend-api/catalog-common `^4.2.1`, backend-api template `^4.2.1` (inconsistent inside the scaffolder itself). `@checkstack/common` registries (`configRegistry = z.registry()` zod-config.ts:232, `Versioned`, `defineSettingsPage`, toJsonSchema) are zod 4; a zod-3 schema from a scaffolded `*-common` is a different type/runtime. Tests (scaffold-templates.test.ts, scaffold-plugin.test.ts:360) check parse/shape, not that the output typechecks or that zod majors agree. doctor's auditSharedDeps (compat.ts:~170) only checks react/react-dom/react-router/@tanstack/react-query.
- Confidence: high on the declaration mismatch (static), runtime effect not executed.
- Fix: template zod -> `^4.2.1`; add zod (and every `@checkstack/common` peer) to FEDERATION_SHARED-style "must overlap host" check in doctor; add a scaffold test that runs `tsgo -b` on a scaffolded workspace.
- Post-1.0 breaking? YES for already-scaffolded plugins (they must migrate zod 3 -> 4), so fix now.

H10. Scaffolder cannot scaffold plugin FAMILIES; output encodes a generic CRUD "widget" shape.
- core/scripts/src/commands/create-args.ts:12 KINDS = full | common | backend-api | backend | frontend | node | react (+ --single, --with-backend-api); create-checkstack-plugin cli-args.ts: single (default) or --packages. No `--family healthcheck-strategy|notification-channel|integration-provider|auth-strategy|queue|cache|storage-adapter|secret-backend|telemetry-source|oncall-provider|voice-provider|tts-engine`. Backend template (templates/backend/src/index.ts.hbs) registers a router + drizzle schema + service (CRUD "widget"); real family plugins are backend-only with `checkstack.pluginId` in package.json, `plugin-metadata.ts` inside the backend package, and depend on a platform `*-backend`/backend-api (e.g. plugins/healthcheck-http-backend/package.json, plugins/notification-slack-backend/package.json depends on `@checkstack/notification-backend`). A third party must delete ~70% of the scaffold and hand-wire engines/bundle/deps.
- Also: the default standalone layout is the single `checkstack.type: "plugin"` package, whose name has no `-common|-backend|-frontend` suffix, so doctor's external dependency rules (dependency-direction.logic.ts `parseAnyScopePackage`, :~270) never classify it (see G3).
- Fix: `--family <id>` driven by a registry in `@checkstack/scripts` (template dir + dependency set per family), each family template compiled in CI; `checkstack.family` is NOT needed in manifest.
- Post-1.0 breaking? No (additive), but templates define the shape authors copy; changing shape later only affects new scaffolds.

H11. Frontend remote name derivation is non-injective.
- core/frontend-api/src/mf-remote.ts `mfRemoteName`: `@acme/widget-frontend` and `@acme-widget/frontend` both -> `acme_widget_frontend`; `registerRemotes(..., { force: true })` (core/frontend/src/plugin-loader.ts:~41) silently replaces. Nothing validates collisions at install or in doctor.
- Fix: collision check at install/doctor (cheap) or encode `/` and `-` distinctly (`__`). Post-1.0 breaking? Changing the derivation = YES (published remotes embed the name at build); adding collision detection = no.

H12. Host-wide closed unions that third-party families need to extend (no core-edit path).
- Brand icons: core/common/src/icons.ts:23 `BrandIconName = "Github" | "Gitlab"`; core/ui/src/components/BrandIcon.tsx:51-56 `brandIcons`; every `icon` field in registries/strategy DTOs is `IconName`/`LucideIconName` (RegistryDefinition.icon is LucideIconName only: core/common/src/registry-definition.ts:25). lucide v1 dropped brands, so a third-party notification channel / auth strategy / integration (Opsgenie, Okta, Google) has no way to show its logo; adding one means editing common + ui. gitops-frontend/src/components/ProviderTypeIcon.tsx:7-8 and ProviderList.tsx:30 hardcode `github`/`gitlab`.
- Auth `clientFlow` is a closed discriminated union (core/auth-common/src/rpc-contract.ts:137-155: oauth | redirect | form(text|password) | credential). LoginPage.tsx:118-143 silently ignores any other `type` (handleProviderClick falls through). A passkey/OTP/magic-link/MFA strategy cannot exist without editing auth-common + LoginPage.
- Fix: widen `icon` to `IconName | { svg: string } | { url: string }` (or a `StrategyIconSlot`), add `clientFlow.type: "custom"` backed by a slot (`AuthFlowSlot`) with metadata `strategyId`; make the login page render unknown types via the slot, fall back to an error row (not silence).
- Post-1.0 breaking? Widening a wire union: no for fillers, but old hosts/clients drop unknown variants (version skew), so do it before 1.0.

## B. Slot / registry inventory with shape findings

Legend: ctx = context type, meta = metadata type, 3p = fillable by third party without core edit (yes means via its owning package), memo = per-row memo needed.

Shell / frontend-api (core/frontend-api/src/slots.ts, settings.tsx, form-slots.ts):
- DashboardSlot `dashboard` (:155): meta DashboardSectionMetadata {priority,title:Text,description:Text,icon,defaultSize}; id doubles as persisted widget id; 3p yes. Id is bare "dashboard" (H3).
- HomeSectionSlot `core.home-section` (:213): meta {id,order,gate,pageTitle,band,title:string,hideable,fallback}; `id` duplicates extension id; `title: string` not Text (H13); 3p yes.
- HomeAttentionInsertSlot / HomeVerdictWarningSlot / HomeTopSlot: no meta (H4).
- AppStatusSlot: ctx {reportStatus}; no meta; 3p yes.
- ShellHeadlessSlot: fine; `ext.headless`.
- TopBarSearchSlot: no meta, single-owner by convention (no exclusivity check: every filler renders).
- TopBarScopeSlot meta {kind:"environment"} closed literal: a plugin cannot add a scope control kind (e.g. "region"); only catalog fills it; consumer is fixed (core/frontend/src/shell/TopBar.tsx:145 renders all fillers regardless of `kind`).
- TopBarActionsSlot meta {position:"notifications"|"account", priority}: closed two groups.
- ShellRightPanelSlot (:330): meta {id,label:Text,shortcut,hideToggle,keepParams,gate}; good shape; `id` duplicates ext id.
- SidebarTopBandSlot, SidebarModeSlot (meta {pathPrefix,label:string}), IaBadgeSlot (meta {node: IaNodeId}), NavItemDecoratorSlot (has contextKey; good), PaletteResultsSlot (PaletteSlotResult title:string), BreadcrumbActionsSlot, IaLandingStatSlot (meta routeIds[]), UserMenuItemsSlot (ctx {accessRules:string[] (raw rule strings), hasCredentialAccount}, meta {priority}).
  - UserMenuItemsContext.accessRules is a raw rule-id array: the exact "bare AccessRule" anti-pattern rlac.md forbids for gating (team-scoped users). CreateSlotArgs guard only inspects METADATA, not CONTEXT. Fix: replace by `principal`/gate evaluator; Post-1.0 breaking: YES to remove, so add the new field now and mark the old one removal-pending.
  - `hasCredentialAccount` leaks the "credential" strategy concept (auth) into a frontend-api foundation type.
- SettingsShellSlot (settings.tsx:154): consumed as `const [shell] = useSlotExtensions(SettingsShellSlot)` (core/frontend/src/App.tsx:587): first filler wins, second silently ignored.
- FieldRendererSlot (form-slots.ts:73): meta {kind, rank}; component props FieldRendererProps (good: typed from FieldKind); 3p yes.
- OptionsResolverSlot (form-slots.ts:170): meta {resolver, resolve}; metadata-only; 3p yes. `ContributedOption.label: string`.
Domain/platform *-common slots: ProblemEvidenceSlot (kindId; defineProblemEvidenceRenderer is positional `(kind, Renderer)` violating the typed-object rule; id not prefixed by contributor), ProblemActionsSlot, StatusWidgetRendererSlot/StatusPageScopeSourceSlot/StatusWidgetEditorPartSlot (manageLink.label:string), DashboardDataSourceSlot/DashboardVisualizationSlot (`newPanelTitle?: string`), Triage* (5), WallLinkViewSlot (label:string), CatalogSystemActions/GroupRow/BulkActions/SystemStateBadges, CatalogBrowseHealth/DataBoundary, SystemTabs/TabSections/OverviewCards/Actions/SettingsSections/RailSections (label/title: string), HealthCheckEditorSection/AssignmentSettingsSection (label:string), HealthCheckConfigDetails/RunDetailExtras/ResultViewer, Incident/MaintenanceDetails, LogEventDetail, TraceCorrelations, StreamSystemLinks, SignalsExplorerTab (label:string, order), AutomationEntityLinkSlot (label:string), TourChaptersSlot (via createFrontendPlugin `tour`), AboutSectionsSlot, TeamDetailSectionsSlot (auth-frontend), SubjectKindSlot (label:string, icon), FollowDetailsSlot (notification-frontend), HealthCheckDiagramSlot (healthcheck-frontend).

H13. i18n-readiness is only half true: text.ts promises "a translation provider can be added after 1.0 WITHOUT changing any definition type" (core/common/src/text.ts:3-9) but most slot metadata labels are plain `string`, not `Text`:
- string: HomeSectionMetadata.title (slots.ts:~190), SidebarModeMetadata.label, PaletteSlotResult.title/subtitle, SystemTabMetadataBase.label (catalog-common/src/system-tabs.ts:144), SystemTabEmptyState.title/description (:127-129), SystemTabGlobalLink.label, SystemTabSectionMetadata.title, SystemActions label (:245), SystemSettingsSections/RailSections title (:288,294), healthcheck editor-slots.ts:33,110, healthcheck-common/src/slots.ts:52, WallLinkView triage-common/src/slots.ts:130, SignalsExplorerTab signals-explorer.ts:226,303, AutomationEntityLink entity-link-slot.ts:17, SubjectKindMetadata.label (SubjectKinds.ts:18), StatusWidgetManageLink.label, DashboardVisualization newPanelTitle, IaLevel1Node.label / IaSettingsSection.label / SettingsGroupMeta.label (core/common/src/ia.ts:36,67-ish; settings.ts:~50, `iaNodeLabel(): string`), FieldUi.label/description/placeholder/help (core/common/src/field.ts: FieldUi, FieldHelp.summary) which is what every third-party strategy config form uses, AuthStrategy DTO displayName/description (string).
- Taking `Text` for a metadata field later widens a READ type: fillers unaffected, but any plugin that reads slot metadata (owners of slots, which includes third parties) and renders `meta.label` as a React child would receive a MessageRef object.
- Fix: switch all the above to `Text` now; consumers go through `useText`/`resolveText` (use-text.tsx exists). Add lint/guard "label-like fields in slot metadata and RegistryDefinition must be Text".
- Post-1.0 breaking? Mostly no for fillers, YES for readers of slot metadata; for `iaNodeLabel(): string` and `FieldUi` yes (return type).

H14. `FrontendPlugin.apis` contract is order-dependent and unowned.
- core/frontend/src/App.tsx:~765-790 rebuilds the whole ApiRegistry on every registry change (`useMemo` on `plugins`), re-running every factory (stateful APIs lose instances mid-session) and `ApiRegistryBuilder.registerFactory` (api-context.ts:13-18) evaluates eagerly in plugin order, so `deps.get(otherRef)` returns `undefined` if the provider plugin registered later (locals register in import-completion order; remotes always later). Any plugin can overwrite core refs (`rpcApiRef`, `fetchApiRef`, `accessApiRef`, `authApiRef`, `loggerApiRef`) silently; no check that `ref.id` is prefixed with the plugin id.
- Fix: lazy/memoized factories with topological resolution, throw on duplicate `ref.id`, reserved ids for core refs. Post-1.0 breaking? Making resolution lazy: no. Rejecting overrides: only breaks abusers (yes for any third party that overrides a core ref).

M15. Registry/loader edge cases.
- plugin-registry.ts register() returns silently with console.warn when pluginId already registered (line ~254), including a third-party remote whose pluginId equals a first-party id (no reserved-id check in installer found; unverified on the backend side). Mention providers (`registerMentionRoutes`, mentions.ts:259, globalThis Map) are never unregistered; `reset()` does not clear them.
- core/frontend/src/plugin-loader.ts `registerFromModule` takes the FIRST export (`Object.values(mod).find(isFrontendPlugin)`), not `default`; two plugin exports in one module (announcement's public-plugin.tsx pattern) are ambiguous and order-dependent. Scaffold uses `export default createFrontendPlugin`. Fix: contract = default export (document + doctor check).
- loadRemotePlugins loads remotes serially (`for ... await`), O(n) boot latency for n installed plugins. Fix: Promise.all with registration in a stable order.
- Settings page id is a GLOBAL url segment (`/settings/<id>`, core/common/src/settings.ts descriptor.id; registry validateSettings throws "registered twice") while route mounts are namespaced `/<pluginId>` (createRoutes). A third-party page id like `monitoring` collides the day core adds it, and the loser (usually the remote, registering later) fails to load entirely. Fix: require third-party settings page ids to be `<pluginId>` or `<pluginId>-*` (doctor + registry), keep legacy first-party ids. Post-1.0 breaking: YES after the first collision.
- `RESERVED_MOUNTS` (core/common/src/ia.ts:228) hardcodes first-party plugin ids (catalog, incident, healthcheck, slo, anomaly, statuspage, telemetry, logstream, ...) inside the foundation `@checkstack/common`. Third-party plugins are limited to `/<pluginId>`; but nothing prevents a third-party pluginId equal to a reserved noun (`systems`, `settings`) from claiming that default mount. Fix: derive from registration, reserve the noun list as data (not plugin ids), reject third-party ids in it. Post-1.0 breaking: no for plugins that stay on `/<pluginId>`.
- FrontendPlugin has special-case first-class fields for specific platform plugins (`tour` -> tips, `mentions`, `foreignSignals`, `redirects`; plugin.ts:~355-470; TOUR_CHAPTERS_SLOT_ID constant duplicated in frontend-api, plugin.ts:~270): only first-party platform features get sugar; third-party platform plugins can only use slots. Accept, but every new field is a permanent addition.
- No `apiVersion`/surface-version declaration on FrontendPlugin or in package.json: `checkstack.engines` (host release semver range) is the ONLY compat field (common/src/plugin-metadata.ts:115-130, doctor compat.ts). `@checkstack/frontend-api` is a federation singleton with `requiredVersion: false` (federation-shared.ts), so a remote runs against whatever frontend-api the host has with NO version negotiation; `@checkstack/ui` and `@checkstack/common` are bundled per remote. Thus the only protection is "never break within a host major" (H1). Not adding an `apiVersion` is acceptable only if H1/H2 guards exist. Post-1.0 breaking? Adding an optional field later: no; but enforcing it later: yes.

M16. Platform frontends with hardcoded provider/plugin knowledge (no core edit path for third parties):
- core/cache-frontend/src/components/CacheConfigTab.tsx:93 and core/queue-frontend/src/components/QueueConfigTab.tsx:62 `selectedPluginId === "memory"` drives the "single instance only" warning. `CachePluginDtoSchema` (core/cache-common/src/schemas.ts:6-12) carries no scope/distributed flag, so a third-party in-process backend never gets the warning and a third-party shared backend named "memory" would. Fix: add `scope: "process" | "shared"` to CachePlugin/QueuePlugin + DTO (required now). Post-1.0 breaking: YES if required later; optional later means wrong default.
- core/auth-frontend: LoginPage.tsx:180-185, RegisterPage.tsx:97, UsersTab.tsx:76, SignInMethodsCard.tsx:66 branch on strategy id `"credential"` (and hardcode the label "Email and password"). builtin-id guard only matches `BUILTIN_*_IDS` constants, not literals. Fix: `clientFlow.type: "credential"` only (already exists), label from DTO.
- core/oncall-frontend/src/external-source.logic.ts:26-30 `KNOWN_LABELS {native, goalert, pagerduty}`; `ScheduleProvider` (core/oncall-backend-api/src/index.ts:~14-24) has no label, so a third-party provider is shown as its capitalized id (`Pagerduty`-style errors). Fix: `label: Text` (+ icon) on ScheduleProvider now. Post-1.0: required field = YES breaking.
- core/pluginmanager-frontend/src/components/SourceForm.tsx:21,44-48,151,228 fixed install-source tabs `npm|tarball|github|catalog` incl. a "Catalog (coming soon)" dead tab; installers are a backend registry (core/backend/src/services/plugin-installers/installer-registry.ts) but the UI is not schema-driven. Fix: source kinds + config schema served by backend; remove dead tab. Post-1.0: no for plugin authors (host-internal).
- core/voice-frontend/src/components/SpeechLibrarySection.tsx:243,260,264,269 "cloud" setup hardcodes OpenAI (`https://api.openai.com/v1`, `gpt-4o-mini-tts`, `alloy`, `openai-api-key` placeholders); library meta has only `setup: "self-hosted"|"cloud"|"provider-native"` (voice-backend-api speech-library.ts). Another cloud TTS/STT (ElevenLabs, Azure) cannot set its endpoint. Fix: entry meta supplies `defaults`/config schema rendered by DynamicForm. Post-1.0: adding optional meta = no.
- core/satellite-frontend/src/lib/capabilities.ts:25-60 `KNOWN_SATELLITE_CAPABILITIES` (5 ids); unknown ids degrade to raw id (fine) but a plugin-contributed capability (`satelliteCapabilityExtensionPoint`, core/satellite-backend/src/capability-registry.ts:176) has no way to supply label/description. Fix: capability registration carries `label: Text, description: Text`; DTO returns them. L.
- core/automation-frontend/src/pages/ArtifactsPage.tsx:132 `useEntityLinks({ kind: "catalog.system", ...})` (platform names a domain entity kind literal) and editor/outcomes.logic.ts:156 `kind.includes("incident")`: platform branching on domain strings. Not caught by any guard (string literals; dependency guards read package.json only). Fix: artifact definitions carry `entityKind` (or the artifact type declares its link kind) and `noun`. M.
- core/status-page-frontend/src/renderers.tsx:680-721 BUILTIN_WIDGET_RENDERERS (+ status-page-common/src/widget-types.ts:442 BUILTIN_WIDGET_IDS) include `incidents`, `maintenance`, `systemHealth`, `groupStatus`, `uptime`; core/frontend/src/public-app.tsx:~60-100,239-249 hardcodes incident/maintenance detail routes and `PublicIncidentDetailView`/`PublicMaintenanceDetailView` live in status-page-frontend. The platform owns domain widgets (the doc's own `statusWidgetTypeExtensionPoint` says owners contribute them). Fix: move incident/maintenance/health widget renderers + public detail views into their owning plugins via StatusWidgetRendererSlot and a `PublicEventDetailSlot`. Post-1.0: removing built-in ids = persisted widget type ids stay (qualified ids unchanged) so no, if ids are kept.
- core/frontend/src/App.tsx:111,467 imports `AnnouncementBanner` from `@checkstack/announcement-frontend` (a DOMAIN plugin) and renders it hardwired; package.json:25 lists it. dependencies.md allows the shell as composition root, but there is no `AppBannerSlot`, so a third party cannot add a global banner (maintenance mode, license notice) and announcements cannot be replaced. Fix: `AppBannerSlot` (meta priority) filled by announcement-frontend. Post-1.0: adding slot = no; removing the hardwired import = no.
- core/telemetry-common/src/schemas.ts:255 push-endpoint kind `z.enum(["otlp","native"])` and telemetry-frontend/src/lib/push-snippets.logic.ts:79-80 `endpoint.kind === "otlp"|"native"`; signals closed trio (signal-model.ts:19, documented deliberate; see accepted).

M17. `HealthCheckDiagramSlot` is defined in a leaf `*-frontend` (core/healthcheck-frontend/src/slots.tsx:43), and `SubjectKindSlot`/`FollowDetailsSlot` (notification-frontend) and `TeamDetailSectionsSlot` (auth-frontend/src/slots.ts:21) likewise; every other domain slot lives in `*-common`. A third-party strategy plugin must depend on `@checkstack/healthcheck-frontend` to contribute a diagram, which doctor's external rule flags (frontend -> non-platform frontend, dependency-direction.logic.ts:findExternalPluginViolations) and which duplicates the whole frontend package into the remote bundle.
- Fix: move slot + `defineHealthCheckDiagram` factory + context types to `healthcheck-common` (re-export from frontend). Post-1.0 breaking: no if re-exported.

M18. Non-uniform extension authoring helpers: `ext.slot/metadata/headless/dashboardWidget` (prefix applied by scope) vs `defineStatusWidgetRenderer({pluginMetadata,id})` (prefix by metadata, id `<pluginId>.<id>.renderer`), `defineDashboardVisualization({pluginMetadata,id})`, `defineDashboardDataSource({spec})`, `defineProblemEvidenceRenderer(kind, Renderer)` (positional, unscoped id), `defineStatusWidgetEditorPart({id})` (raw id), `defineFieldRenderer` (returns {metadata,component} to spread), `defineOptionsResolverExtension` (metadata only), `tour` field. Six id-minting conventions; ids are persisted/uniqueness-relevant (H7). Fix: all define* take `{ scope }`/`extensionScope` or all derive from pluginMetadata; one id rule. Post-1.0: YES to change minted ids.

M19. `OptionsResolverSlot` resolve signature `Promise<ContributedOption[]>`: no pagination/search/abort (`ContributedOption{value,label,description}` form-slots.ts:~150). Large option sets (secrets, streams) cannot be searched incrementally; adding `{query, signal, cursor}` args later is additive for args (object) but changing return to a page is breaking. Fix: return `{ options, nextCursor? }` now. Post-1.0: YES for return shape.

M20. `FieldRendererProps` is a good typed-object but grows by adding fields (additive) and `FieldKind.fallback` is a closed string set ("text"...). A kind with a fallback that is not built in cannot degrade. L.

L21. PaletteSlotResult duplicates `SearchResult` (command-common) "structurally", with a closed `type: "entity"|"command"|"setting"` and `iconName?: string` (not IconName). Fix: reuse IconName/Text. L.

L22. Slot contexts are spread into component props (ExtensionSlot.tsx ExtensionComponent `props = context`): context keys `key`, `ref`, `children` have React semantics (SettingsShellSlot uses `children` intentionally). A context field named `key` would be swallowed. Add a guard test over all slot ctx types. L; post-1.0 breaking if found later = yes.

## C. Per-family "can a third party do it without a core edit?" (frontend side)

| Surface | Mechanism | Schema-driven / 3p without core edit | Gaps |
| --- | --- | --- | --- |
| Settings section/page | `FrontendPlugin.settings.{pages,sections}` + `defineSettingsPage` | yes | page id global (M15); label/Text ok; icon LucideIconName only |
| Route / nav item | `routes[]` + `createRoutes` ia placement | yes under existing IaNodes | level-1 closed (accepted); mount namespaced; RESERVED_MOUNTS data |
| Dashboard widget | `ext.dashboardWidget` | yes | bare slot id; icon is a component (ok) |
| Status-page widget renderer | `defineStatusWidgetRenderer` | yes | manageLink.label string; builtins in platform (M16) |
| Problem evidence renderer | `defineProblemEvidenceRenderer` | yes | positional args, unscoped id (H7/M18) |
| Automation action/trigger config UI | schema (`field.*`) + FieldRendererSlot/OptionsResolverSlot | yes (no hardcoded action ids found in automation-frontend) | resolver return not paged (M19); entity links literal (M16) |
| Notification strategy config UI | DynamicForm via notification DTO (DeliveryChannelSetupPage) | yes | icon lucide-only (H12) |
| Integration provider config UI | ConnectionEditorPage via provider DTO schema | yes | icon lucide-only |
| Auth strategy | clientFlow + configSchema | partial | closed clientFlow, "credential" literal, brand icons (H12, M16) |
| Health-check strategy / collector config | HealthCheckEditorPage + CheckItemCard via schema; diagrams via slot | yes | diagram slot in leaf frontend (M17) |
| Telemetry source | SourceEditorPage via source schema | yes | closed signals/endpoint kinds (accepted/M16) |
| Queue / cache backend config | schema DynamicForm | yes | `"memory"` literal (M16) |
| Secret backend | BackendSetupPage via `config.backends[]` | yes (no hardcoded ids found; secrets files are being edited by others, not deeply read) | - |
| Storage adapter | AdapterSetupPage via schema | yes | not deeply read |
| Voice / TTS / STT provider | ProviderSection + SpeechLibrarySection | partial | OpenAI defaults hardcoded (M16) |
| On-call provider | external-source section | partial | label map hardcoded (M16) |
| GitOps provider | ProviderEditorPage | partial | provider icon github/gitlab only |
| Plugin install source | SourceForm | no | closed tabs (M16) |
| Global banner / app chrome | none | no | AnnouncementBanner hardwired (M16) |

## D. Scaffolder / tooling findings

G1. Dependency-direction guard blind spots (core/scripts/src/doctor/dependency-direction.logic.ts, scripts/check-dependency-direction.ts, scripts/eslint-rules/cross-domain-imports.mjs):
- Only packages whose NAME matches `^@checkstack/(.+)-(common|backend-api|backend|frontend)$` have a stem (line ~125). Everything else is invisible. Probe (scratchpad/probe.ts) found, today: `@checkstack/backend-api -> healthcheck-common` (H8), `@checkstack/sdk -> 13 domain *-common`, `@checkstack/satellite -> healthcheck/logstream/metricstream/tracestream/k8s-events-common` (doc'd exception), `@checkstack/frontend -> announcement-frontend` (composition root), `@checkstack/e2e`, `@checkstack/screenshots` (dev-only). Packages like `secrets-backend-local`, `secrets-backend-vault`, `healthcheck-execution`, `voice-speech-prefetch`, `usage-ingest`, `ingest-utils`, `otlp-wire` have no stem so a platform-ish package named this way can import domain code unnoticed.
- Layer classification is two hand-kept lists: PLATFORM_PLUGINS (lines ~36-85), DOMAIN_PLUGINS (~88-110) plus "plugins/ = domain by location". A new platform plugin needs a manual list edit (the guard fails with unclassified stem: good, but only for `core/`), and a platform host shipped under `plugins/` is mislabeled domain (then its strategies can't depend on it as `*-backend`: same-layer rule). `k8s-events` is listed though it lives in plugins/.
- Foundation layer (common, backend-api, frontend-api, ui, template-engine, drizzle-helper, ...) is not modeled: no rule "foundation must not import platform/domain" (H8; common/src/ia.ts RESERVED_MOUNTS names domain plugin ids; ui has `resolveSystemLabel` in core/ui/src/utils/system-label.ts).
- Checks package.json deps only (+ ESLint no-cross-domain-* for domain<->domain imports). Platform -> domain SOURCE imports are covered only indirectly by undeclared-imports.test; relative-path imports across packages (`../../catalog-common/src/x`), `import.meta.glob`, string plugin ids (`useEntityLinks({kind:"catalog.system"})`, `queryKey: [["healthcheck"]]`, `routeId: "catalog.systemDetail"`), `fetch("/api/<plugin>/...")` are invisible.
- The ESLint dependency rules and `enforce-package-metadata` are monorepo-only: the published `@checkstack/eslint-plugin` (core/eslint-plugin/src/index.mjs, version 0.0.0) exports ONE rule (`porcelain-visual-rules`); third-party authors get none of no-direct-rpc-in-components, prefer-gated-mutation, no-mutation-in-deps, no-unguarded-animation, no-cross-domain-*. Adding rules to `recommended` later makes third-party CI fail on a minor bump.
- doctor external rule (findExternalPluginViolations ~:270-330) compares only `*-backend`/`*-frontend` suffix names: a single-package plugin (`@acme/widget`, the DEFAULT standalone layout) has no suffix, so another plugin importing `@acme/widget/backend` or `/frontend` is never flagged; and an external plugin depending on another third-party plugin's `-backend` (same vendor) is flagged even for a legit host+strategy pair unless it uses a `-backend-api` (no scaffold for that pair besides `--with-backend-api`). Also `isPlatform` uses the CURRENT doctor's PLATFORM_PLUGINS, so a plugin built for a newer host that depends on a newly added platform backend is flagged by an older doctor.
- Fix: (1) model a `foundation` list and forbid foundation -> platform/domain; (2) classify unsuffixed `@checkstack/*` by an explicit `checkstack.layer: "foundation"|"platform"|"domain"|"tooling"` field in package.json (replaces lists, still checkable); (3) add a source-literal guard that derives every registered plugin id / registry id / route id from `captureRegistrations` + `resolvePluginRoutes` (like scripts/triage-kinds-contributed.test.ts does for triage) and fails when a platform-layer frontend/backend src compares against or constructs a domain id; (4) publish the dependency rules in `@checkstack/eslint-plugin`; (5) doctor: understand `checkstack.type: "plugin"` parts (subpath imports `<pkg>/backend|frontend`).
- Post-1.0 breaking? Adding `checkstack.layer` optional: no. Tightening rules: no for plugins (they are tooling). Moving code out of foundation: yes unless re-exported.

G2. `checkstack.type` values are defined in four places that disagree:
- `pluginPackageTypeSchema` (core/common/src/plugin-metadata.ts:~95): backend | frontend | common | backend-api | plugin.
- ESLint VALID_TYPES (scripts/eslint-rules/enforce-package-metadata.mjs:5): adds `tooling`.
- backend loader skip (core/backend/src/utils/plugin-discovery.ts:63) and dev-server (dev-deps-resolver.ts:55): `tooling` + `backend-api`.
- doctor `ENTRY_POINT_BY_TYPE` (doctor/manifest.ts:~28) and scaffolds: node/react templates emit `"type": "tooling"` (templates/node/package.json.hbs, react/package.json.hbs; create-checkstack-plugin's own package.json) but `installPackageMetadataSchema` rejects `tooling` (doctor `toPackages` silently drops it; a `tooling` package listed in `checkstack.bundle` cannot validate). No `type` for: platform-extension "host" packages, theme/asset packs, "preset" packs, a pure backend-less frontend widget pack.
- Fix: one exported const list (`CHECKSTACK_PACKAGE_TYPES`) in `@checkstack/common` used by schema, ESLint rule, discovery, doctor; decide whether `tooling` is installable (no) and put it in the schema as `non-installable`. Add `"library"` or accept `tooling`.
- Post-1.0 breaking? Adding enum members: no. Renaming: yes.

G3. Doctor / plugin-pack coverage:
- scripts/check-plugin-pack.logic.ts `isValidatedOnPublish`: validates only packages that declare a `pack` script (opt-in) and the glob scans `core/*/package.json` + `plugins/*/package.json` only. Probe: 120 core + 5 plugins packages with `checkstack.type` have NO `pack` script (all of core except 20; plugins: backstage-{backend,common,frontend}, integration-webhook-frontend, k8s-events-backend), so they are never validated by `check:plugin-pack`; first-party plugins also omit `checkstack.engines` (exempt via isFirstPartyPackage) and use `bunx @checkstack/scripts plugin-pack`, i.e. the first-party corpus does not exercise the same path as third-party packages. Fix: validate every non-private package with `checkstack.type` (drop the opt-in), and run `doctor` over the scaffolded output of every kind in CI.
- doctor never runs: slot-reads (scripts/slot-reads.test.ts is monorepo-only: a third-party filler that reads undeclared procedures is not caught), frontend-extension id collisions, settings page id collision with core, config-form checks (check-form-controls/hints/references/validation-toasts/settings-forms are monorepo-only), `no-false-all-clear`, `gated-query-usage`. It runs: manifest, plugin-id, compat (engines, shared-deps), layering (single only, relative imports only: layering.ts IMPORT_SPECIFIER skips package-name self-imports like `@acme/widget/backend` from src/frontend), dependency direction, ai-exposure, api-docs, input-bounds, ia-placement, manage-capabilities, settings, capabilities, config-bounds.
- ia-placement sentence-case allowlist (core/frontend-api/src/ia-audit.ts:55-67 DEFAULT_SENTENCE_CASE_ALLOWLIST: AI, API, Checkstack, GitOps, Jira, LDAP, MCP, SAML, SLO(s), Slack, Webex): doctor passes the default (doctor.ts auditIaPlacement call has no override) and plugin-pack runs doctor first, so a third party label like "Sync with Opsgenie" fails and can't be packed; no per-plugin allowlist config. Fix: `checkstack.brandNames: string[]` in package.json (read by doctor) or auto-allow words from `pluginMetadata.title`. Post-1.0: no.
- Scaffold output has no `checkstack.family`/`apiVersion`; `engines` is `^<host major>.0.0` computed from the host release (scaffold/host-engines.ts): good. Templates put `@checkstack/*` in `dependencies` (rewritten to concrete caret ranges) not `peerDependencies`; with singletons shared at runtime, the plugin's own copy of `@checkstack/common` (not in FEDERATION_SHARED) is bundled/installed per remote/runtime store root (runtime-package-dir.ts: per-install roots), so module-level registries in `@checkstack/common` (`configRegistry` zod-config.ts:232, `defineMessages`) are NOT globalThis-keyed like `registered-context.ts`. UNVERIFIED RISK: field-hint metadata registered in a plugin's copy may be invisible to the host's `toJsonSchema`. Needs a runtime check by the owner of plugin-loading.
- Post-1.0 breaking? Scaffold changes only affect new plugins; peer/dep layout of published plugins: changing it later = yes for reinstalls.

G4. Scaffold output that is itself contract (cheap to change now, costly later):
- Package naming `<base>-common|-backend|-frontend|-backend-api` and `pluginId = baseName` (templates/common/src/plugin-metadata.ts.hbs) with `checkstack.pluginId` optional; first-party strategy plugins instead use `plugin-metadata.ts` in the backend package (plugins/healthcheck-http-backend/src/plugin-metadata.ts) and pluginId in package.json: two conventions.
- exports: `".": { "import": "./src/index.ts" }` + `main: src/index.ts` (TypeScript SOURCE entry, not built): plugin tarballs ship .ts, so the host's Bun/TS version and tsconfig are part of the plugin contract (no `types`/`dist`); single-package `exports` `./common|./backend|./frontend` (core/common/src/plugin-package.ts:23-32) are fixed names.
- `checkstack` block fields (type, pluginId, bundle, engines, usageInstructions, allowInstallScripts) are the install contract (zod `pluginCheckstackBlockSchema` is NOT `.strict()`, so typos like `checkstack.engine` pass silently). Fix: `.strict()` for third-party validation in doctor (warn on unknown keys).
- `FrontendPlugin` module contract: MF remote exposes `./plugin`, first isFrontendPlugin export wins (M15).
- Hardcoded versions in templates (`@module-federation/vite 1.16.15` exact, `vite ^8.4.0`, `react-router ^8.5.1`, `lucide-react ^1.91.0`) drift from the host; only react/react-dom/react-router/@tanstack/react-query are compared (FEDERATION_SHARED) and a mismatching `@module-federation/vite` vs host MF runtime has only a runtime console diagnostic (core/frontend/src/shared-version-check.ts).
- Post-1.0 breaking? exports/main shape, checkstack block keys, `./plugin` expose name: YES (they are the install/load contract). Templates' dependency versions: no.

G5. Guards inventory and blind spots
- check:dependency-direction (scripts/check-dependency-direction.ts): package.json deps; lists hand-maintained; foundation unmodeled; unsuffixed packages ignored; no source/literal scan (G1).
- ESLint no-cross-domain-{frontend,backend}-imports: domain<->domain only, `@checkstack/` specifiers only, relative cross-package paths ignored; platform->domain not linted.
- scripts/triage-kinds-contributed.test.ts, scripts/secrets-platform-backend-neutral.test.ts, scripts/storage-guards.test.ts, scripts/builtin-id-branches.test.ts: one-off, bug-specific guards. builtin-id-branches (scripts/check-builtin-id-branches.logic.ts:16-23) matches only `BUILTIN_*_IDS.x` constants in `core/*-frontend/src` + `plugins/*-frontend/src`; it does NOT scan `core/frontend/src` (pattern requires `-frontend`), `core/ui/src`, `core/frontend-api/src`, backends, nor raw literals (`"memory"`, `"credential"`, `"github"`, `"catalog.system"`). Generalize to: collect every registered id from captureRegistrations/frontend plugins and flag literal comparisons in platform code (as triage-kinds-contributed does) for ALL registries.
- scripts/registry-id-stability.test.ts + registry-id-stability.snapshot.json: backend registry ids/versions only (75 ids); no frontend (slot/field-kind/resolver/message-key) equivalents (H2).
- scripts/route-stability.test.ts: route ids/paths/legacy/chrome/listed (good); covers first-party only.
- scripts/frontend-extension-ids.test.ts: ids of first-party fillers only.
- check:api-stability: RPC contracts only (good) with `--base`. No equivalent for TS exports (H1), extension-point shapes, slot types, GitOps manifests partly (gitops-api-version.test.ts), config `x-*` hints.
- generate:export-snapshots:check: sync check, name+kind only, no base compare (H1).
- check:plugin-pack: opt-in by `pack` script (G3).
- scripts/extension-catalog-imports.test.ts + generate:extension-catalog: every exported createSlot/createExtensionPoint needs JSDoc (doc coverage), imports in examples resolve against exports-snapshot; no duplicate-slot-id detection (generate-extension-catalog.logic.ts only detects listing-page name collisions).
- scripts/slot-reads.test.ts, home-section-frame.test.ts, problem-evidence-renderers.test.ts: first-party filler conventions only.
- core/eslint-plugin: one rule; scripts/eslint-rules: monorepo-only (see G1).
- Missing guards worth adding: (a) slot context/metadata shape snapshot (H1/H2); (b) "metadata labels must be Text" (H13); (c) slot-ctx key reserved names (L22); (d) single-owner-slot exclusivity (SettingsShellSlot, TopBarSearchSlot, SidebarModeSlot per prefix) at registration; (e) scaffold output typechecks + doctor passes for every kind in CI (H9); (f) third-party-simulation fixture plugin in-tree that fills every slot / registers every extension point using ONLY published entry points (the "extension-catalog-imports" test checks imports exist but not that a filler compiles).

G6. core/sdk: generated; only `healthcheck` and `integration` helper subpaths are hardcoded in scripts/generate-sdk.ts (outputs list in header); `package.json` dependency list = every *-common (so SDK depends on all domain commons by design). A third-party strategy family cannot add an SDK helper subpath. L. Post-1.0: adding subpaths: no.

## E. Considered and accepted (with reason)
- IaNodes level-1 closed set (core/common/src/ia.ts:18-30, comment "a plugin can never add a level-1 node"): deliberate IA decision; adding nodes later is additive (`IaNodeId` union grows). Caveat: any plugin code with `Record<IaNodeId, X>` would stop compiling when a node is added: note in docs.
- Settings groups personal/organization/platform closed (settings.ts SETTINGS_GROUP_META): same reason, additive.
- Telemetry signals logs|metrics|traces closed (telemetry-common/src/signal-model.ts:19, documented as platform change): additive later; exhaustive `Record<TelemetrySignal,...>` in host UI (telemetry-frontend binding-editor.logic.ts:21, push-snippets.logic.ts:53) are host-internal.
- Automation condition/trigger DSL kinds in automation-frontend editor (expr/time/state/outcome): language constructs, not plugin registries.
- Host shell importing auth-frontend, command-frontend, signal-frontend, status-page-frontend (core/frontend/package.json:25-35): dependencies.md names the shell the composition root; only AnnouncementBanner (domain) flagged (M16).
- `FEDERATION_SHARED["@checkstack/frontend-api"].requiredVersion = false` (no version negotiation): acceptable only because `checkstack.engines` + no-break-in-major; conditional on H1/H2 guards being added.
- Per-plugin MF bundling of `@checkstack/ui` (federation-shared.ts comment): contexts unified via registered-context.ts (globalThis key). Accepted; the key names are contract and are not snapshotted (add to H2 list).
- Level-1 icon SVG paths hardcoded in host (core/frontend/src/shell/IaNodeIcon.tsx): only for closed platform nodes.
- Satellite KNOWN capabilities graceful fallback (satellite-frontend capabilities.ts): degrades to raw id; low priority (L in M16).
- `FieldUi.hiddenWhen`, `x-*` hints being plain data: good design, no change.
- Route mounts namespaced `/${pluginId}` with reserved flat nouns only for listed first-party plugins (type-checked via `MountOf`): good; only the id-in-foundation smell remains (M15).

## F. Coverage table (surface, package, checked, findings count)
| Surface | Package / file | Checked | Findings |
| --- | --- | --- | --- |
| createFrontendPlugin / FrontendPlugin | core/frontend-api/src/plugin.ts | yes | H4,H7,H14,M15,M18 (5) |
| Extension branding, createSlotExtension, extensionScope, define* | plugin.ts | yes | H4,H7,M18 (3) |
| Plugin registry (register/unregister/routes/settings) | frontend-api/src/plugin-registry.ts | yes | H7,M15 (2) |
| Slot core (createSlot, CreateSlotArgs, contextKey) | frontend-api/src/slots.ts | yes | H3,H4,H5,H13,L22 (5) |
| DashboardSlot | frontend-api slots.ts:155 | yes | H3 (1) |
| HomeSectionSlot / HomeTop / AttentionInsert / VerdictWarning | slots.ts | yes | H4,H13 (2) |
| AppStatusSlot, ShellHeadlessSlot, TopBarSearch/Scope/Actions | slots.ts | yes | H4,H6 (2) |
| ShellRightPanelSlot, SidebarTopBand/Mode, IaBadge, NavItemDecorator | slots.ts | yes | H13 (1) |
| PaletteResultsSlot, BreadcrumbActionsSlot, IaLandingStatSlot | slots.ts | yes | L21,H4 (2) |
| UserMenuItemsSlot | slots.ts:550 | yes | ctx accessRules raw rules (1) |
| SettingsShellSlot + settings registry | frontend-api/settings.tsx | yes | single-owner, page-id collision (2) |
| FieldRendererSlot / OptionsResolverSlot | frontend-api/form-slots.ts | yes | H5(rank),M19,M20 (3) |
| ExtensionSlot / useSlotExtensions / LazyContribution | frontend-api/components, use-slot-extensions.ts | yes | H5,H6,H7 (3) |
| apis / ApiRegistry | api-context.ts, core/frontend/App.tsx | yes | H14 (1) |
| routes / ia / mounts / RESERVED_MOUNTS | core/common/src/routes.ts, ia.ts | yes | M15 (2) |
| icons / BrandIconName / DynamicIcon | common/icons.ts, ui BrandIcon/DynamicIcon | yes | H12 (1) |
| Text / defineMessages | common/text.ts | yes | H13,H2 (2) |
| defineFieldKind / defineConfigRegistry / FieldUi | common/field.ts | yes | H13,H2 (2) |
| Settings descriptors | common/settings.ts | yes | M15,H13 (2) |
| Federation / MF remote | frontend-api/federation*.ts, mf-remote.ts, frontend/plugin-loader.ts | yes | H11,M15 (3) |
| Host shell | core/frontend/src | yes | M16 AnnouncementBanner, M15 loader (2) |
| core/ui | core/ui/src | yes | H12 (brand icons), system-label (2) |
| about / auth / catalog / dashboards / healthcheck / incident / logstream / maintenance / notification / problems / status-page / telemetry / tips / tracestream / triage / automation slots | respective *-common / *-frontend | yes | H13,H5,M17,M16 (12) |
| auth-frontend (strategies) | core/auth-frontend | yes | H12,M16 (3) |
| notification-frontend | core/notification-frontend | yes | none beyond H12/H13 (0 own) |
| integration-frontend | core/integration-frontend | yes | none own (0) |
| healthcheck-frontend | core/healthcheck-frontend | yes | M17 (1) |
| telemetry-frontend | core/telemetry-frontend | yes | M16 (1) |
| status-page-frontend | core/status-page-frontend | yes | M16 (1) |
| dashboards-frontend | core/dashboards-frontend | partial (slots read, panels not) | 0 |
| automation-frontend | core/automation-frontend | yes | M16 (2) |
| ai-frontend, problems-frontend, embed-frontend, settings-frontend, navigation-frontend, command-frontend, tips-frontend, triage-frontend | core/* | grepped for hardcoded ids | 0 |
| voice-frontend | core/voice-frontend | yes | M16 (1) |
| satellite-frontend | core/satellite-frontend | yes | M16 (1) |
| pluginmanager-frontend | core/pluginmanager-frontend | yes | M16 (1) |
| gitops-frontend | core/gitops-frontend | yes | H12 (1) |
| cache / queue frontend | core/cache-frontend, queue-frontend | yes | M16 (2) |
| secrets / storage frontend | core/secrets-frontend, storage-frontend | grepped only (files under edit by others) | 0 |
| oncall-frontend | core/oncall-frontend | yes | M16 (1) |
| Scaffolder (bun run create) | core/scripts/src/commands, scaffold, templates | yes | H9,H10,G4 (3) |
| create-checkstack-plugin | core/create-checkstack-plugin | yes | H10 (default single layout) |
| doctor / plugin-pack / compat | core/scripts/src/doctor, commands, compat | yes | G2,G3 (2) |
| dependency-direction logic + guard + eslint | core/scripts/src/doctor/dependency-direction.logic.ts, scripts/eslint-rules | yes | G1,H8 (2) |
| core/eslint-plugin | core/eslint-plugin | yes | G1 (1) |
| core/sdk + generate-sdk | core/sdk, scripts/generate-sdk.ts | yes | G6 (1) |
| scripts/* guards | see G5 | yes | G5 (1) |
