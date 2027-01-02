# @checkstack/embed-backend-api

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/embed-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Say which plugin you are in one way

  Every helper that names something for your plugin takes one object with `plugin` and a local `id`, and builds the full id itself. You no longer type your plugin id into a string, so an id can not drift from the plugin that owns it. No id value changed, so stored data and permissions keep working without a migration.

  BREAKING CHANGES:

  - `defineResource`, `defineAccessRule`, `defineCapabilities` and `defineMessages` take one object: `defineResource({ plugin: pluginMetadata, id: "station", ... })`.
  - `createRoutes({ plugin: pluginMetadata, routes })` takes the plugin metadata, not a repeated id string.
  - `createClientDefinition({ plugin: pluginMetadata, contract })` replaces `createClientDefinition(contract, pluginMetadata)`.
  - `createSignal`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `defineHook`, `defineProblemKind`, `defineTourChapter`, `defineAiToolRef`, `defineEmbedWidget` and the dashboard and status page spec helpers take `{ plugin, id, ... }`.
  - `extensionScope(pluginMetadata)` is `extensionScope({ plugin: pluginMetadata })`.
  - `qualifyResourceType(pluginId, resource)` is `qualifyResourceType({ pluginId, resource })`, and `qualifyTipId` takes `{ plugin, id }`.
  - The curried factories are plain functions: `createAlertTypeFactory(plugin).defineAlertType(...)` is `defineAlertType({ plugin, id, ... })`, and `createDiagramExtensionFactory(plugin, id)(...)` is `defineDiagramExtension({ plugin, ... })`. `createCollapseKeyBuilder` and `createSubjectKindBuilder` take one object.

- fe5dedc: Use one word per concept in every contract

  A contribution has an `id`, a `label`, an optional `description`, an `icon` and an `order` (lowest first), whichever extension point it goes to. Voice providers and GitOps provider types are registry definitions now, so they can set `order`, `docsUrl` and `icon` like every other entry. The fields of the API and the stored values keep their names.

  BREAKING CHANGES:

  - The name of a contribution is `label`. It replaces `displayName` (voice providers and engines, mention providers), `name` (search providers, automation templates, AI skills, speech library entries), `title` (triage sources, storage namespaces, AI guidance, AI tools, embed and dashboard widgets) and `kindLabel` (secret references).
  - The own id is `id`. It replaces `sourceId`, `scope`, `view`, `dimension`, `kind` (satellite capability), `name` (usage metric), `dataSourceId`, `widgetId` and `visualizationId`.
  - A position is `order`, lowest first. It replaces `priority` of search providers and triage responders and `rank` of triage task kinds. Search providers sorted the highest first: turn your number around (the default is 100).
  - "The strongest wins" is `precedence`: it replaces `priority` of text-to-speech and speech-to-text engines.
  - `featured` of a check template is `featuredOrder`.
  - An icon is `icon`, not `iconName`, for commands and alert types. An alert type has `label`, `description` and `icon` directly, not in `display`.
  - A connection check is `testConnection`, not `test` or `testDraft`. The result of an action, a delivery and a parse says `ok`, not `success`. The default secrets backend says `isDefault`, not `default`.
  - A dashboard data source has `query: Versioned`, a visualization has `options: Versioned` and a satellite capability has `payload: Versioned`. They replace the separate schema, version and migrations fields. The stored version numbers are the same.
  - A satellite capability handler no longer receives `version`: the platform migrates the payload first.
  - The argument of `register` is the definition. `aiToolExtensionPoint`, `aiScriptContextExtensionPoint` and `problemMuteSourceExtensionPoint` have no wrapper object, and `defineStorageAdapter` takes the adapter. `registerTemplates` is `register`.
  - `storedConfig` of a GitOps provider type is `config`.
  - `ai.title` and `ai.name` of a procedure are `ai.label` and `ai.id`.
  - `order` is optional in the metadata of system tabs, overview cards, settings sections and signals tabs, and `readGate` is `gate`.

- fe5dedc: Every plugin-defined id now carries a REQUIRED human name, so the UI never has to show a raw id.

  BREAKING CHANGES:

  - `FilterDefinition.label` (automation-backend-api), `ReadinessCheck.label` and `PluginReadinessCheck.label` (backend-api), git-ops `EntityKindDefinition.label`, `TriageIssueSource.title`, `TriageTaskSource.title`, `TriageTimelineProvider.title`, `CallConversationEngine.displayName`, `StorageNamespaceDefinition.title`, `ProblemMuteSource.noun` and `NotificationAcknowledgeAction.label` are required (previously optional and defaulted to the id or the name).
  - New required fields: `PinnedArtifactProvider.label` (outbound-proxy-backend-api), `EntityLinkProvider.label` (embed-backend-api) and `PublicHostResolver.label` (backend-api).
  - `HomeSectionMetadata.title` and `DashboardSectionMetadata.title` (frontend-api) are required.
  - Add the missing field to every registration; see `plans/problem-page/NAME-INVENTORY.md` for the full before and after.

### Minor Changes

- fe5dedc: Embedded widgets still load when a system description, a problem title, a check name or the tags of a dashboard are long. The text is shortened. For plugin authors: `clipLabel` does this for any widget text.
- fe5dedc: The saved dashboards home widget works for users without a linked system. A widget whose data belongs to no system declares `viewerScoped` and lists what the signed-in viewer may read.
- fe5dedc: Status-page and embed 1.0 contract freeze: two new `*-backend-api` packages hold everything a contributor imports, and the closed vocabularies (binding kinds, subscriber categories, mention types) are declared by the contributing plugins.

  - New `@checkstack/status-page-backend-api`: `defineWidgetType`, `statusWidgetTypeExtensionPoint`, `WidgetTypeDefinition`, `WidgetResolveContext`, `NO_WIDGET_BINDING` and `statusPageHooks`. The registry and routes stay in `@checkstack/status-page-backend`.
  - New `@checkstack/embed-backend-api`: `defineEmbedWidget`, `widgetExtensionPoint`, `entityLinkProviderExtensionPoint`, the provider and widget types and `chunkIds`. The registries stay in `@checkstack/embed-backend`.
  - A widget binding is an open string (`"none"` or any kind the plugin defines). A subscriber category is declared by the widget (`subscriptionCategory: { id, label, defaultEnabled? }`), stored as `<pluginId>.<id>` and mapped to a notification by its source plugin, so there is no closed list and no source-to-category table. The public page returns the categories its own blocks feed (`subscriptionCategories`) and the builder shows their labels from `listWidgetTypes`.
  - A widget declares the public detail kind its mentions link to (`detailKind` next to `mentionType`); `resolvePublicMentions` echoes it, so the public frontend keeps no mention-type table.
  - `WidgetResolveContext.cache` takes `{ key, loader }` and the context gains `locale`, `now` and `signal`. Embed widgets resolve with `locale`, `signal` and `principal`. A widget's public DTO has a `dtoVersion` (default 1) that every resolved status-page block and every embed envelope carries.
  - The status-page access parent is one declared value (`statusPageParentResource` in status-page-common) read by the inheritance, the audience sink and the edit-time gate; `system-gate.ts` holds no literal. A widget id namespace other than the plugin's own is accepted only for the plugins on the declared alias list (`WIDGET_ID_NAMESPACE_ALIASES`), so a plugin can no longer squat `statuspage.*`. `rendererRemote` must be an npm package name.
  - Embed widgets: `title`/`description` take `Text`, `dataSource` is optional provenance whose procedure is validated as a qualified id owned by the contributing plugin. Entity-link providers answer with generic `subjects` (`{ type, id, name?, bound, readable }`) and build the "Open in Checkstack" link with the async `openUrl({ subject })`.
  - Data migration `0010_qualify_subscription_categories` rewrites stored subscriber categories (`incident` -> `incident.incident`, `maintenance` -> `maintenance.maintenance`, `health` -> `healthcheck.health`); idempotent, NULL ("every category") is untouched.

  State and scale: widget and entity-link registries are code-backed per-pod registries (every pod loads the same plugins); the stored values (page layouts, subscriber categories) live in Postgres, so a read returns the same answer on every pod.

  BREAKING CHANGES:

  - `@checkstack/status-page-backend` no longer exports `statusWidgetTypeExtensionPoint`, `defineWidgetType`, the widget types or `statusPageHooks`; import them from `@checkstack/status-page-backend-api`. `@checkstack/embed-backend` no longer exports `defineEmbedWidget`, `widgetExtensionPoint`, `entityLinkProviderExtensionPoint`, the provider/widget types or `chunkIds`; import them from `@checkstack/embed-backend-api`.
  - `WidgetTypeRegistry.register` and `WidgetRegistry.register` take one object (`{ definition, pluginMetadata }`, `{ registration, plugin }`).
  - `WidgetBindingKind`, `SubscriptionCategory` and `SubscriptionCategorySchema` are open strings; `SUBSCRIPTION_CATEGORIES`, `SUBSCRIPTION_CATEGORY_LABELS`, `DEFAULT_SUBSCRIPTION_CATEGORIES` and `sourcePluginIdToCategory` are removed; `clampSubscriptionCategories` takes `{ raw, available }`. A widget's `subscriptionCategory` is an object, not a string.
  - `WidgetResolveContext.cache(key, loader)` is `cache({ key, loader })`; the context requires `locale` and `now`. `EmbedWidgetResolveContext` requires `locale`.
  - `resolvePublicMentions` returns `detailKind` per reference; a widget with `mentionType` but no `detailKind` never links. The frontend `BuildDetailHref` takes `kind: string` and may return `undefined`.
  - `PublishedStatusPage` gains `subscriptionCategories`; resolved blocks and embed envelopes gain `dtoVersion`. The embed `dataSource` is optional.
  - `EntityLinkResolution` has `subjects` instead of `boundSystemIds`, `readableSystemIds` and `systemNames`; `EntityLinkProvider.urlFor` is replaced by the async `openUrl`.
  - A plugin registering a status-page widget under a foreign `idNamespace` that is not on the alias list, and an embed widget whose `dataSource.procedure` belongs to another plugin, now throw at registration.

### Patch Changes

- fe5dedc: A plugin that passes its unit tests starts on a real instance.

  Every extension point declares what its methods take (`createExtensionPoint({ contributions })`): how an id is written, and which configs must be described and bounded. `createTestPlugin` and `checkstack-scripts doctor` check contributions against it with the new `checkContribution`, and jobs and workers with the new `createJobClaims`. Before, they accepted what the host refused at boot.

  BREAKING CHANGES:

  - `createTestPlugin` throws where the host would: on a contribution without an id, with an id outside the plugin's namespace or used twice, on a config schema with an undescribed or unbounded field, and on a misspelled method of an extension point handle. Fix the contribution; the plugin would not have started.
  - `createTestPlugin` throws on a repeated job or worker id and on an invalid cron pattern. Give each its own id and a valid pattern.
  - `createTestPlugin` throws on two hook subscriptions with the same `workerGroup` and when a plugin emits a hook of another plugin. Give each subscription its own group and emit only your own hooks.
  - `createTestPlugin` throws on a hook payload its schema refuses, in `emitHook` and `fireHook`. Send a payload of the declared shape.

  The host uses `createJobClaims` too, so both always agree. A job with an invalid cron pattern now fails when the plugin registers it.

  A scaffolded speech engine now gets the id a host accepts for its library entry (`<plugin id>.<name>`).

  Pass `firstParty: true` to test a plugin that ships with the platform; built-in plugins keep a few ids from before these rules.

- fe5dedc: The platform imports its own names from the `/host` entries of the shared packages, and the code examples in the API documentation compile against the current API.
- fe5dedc: Every extension point declares a description and the version it appeared in (`since`), so the extension catalog, the API report and the plugin manager can show them.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [bbd7a96]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/embed-common@1.0.0
