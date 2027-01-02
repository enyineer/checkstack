# @checkstack/backstage-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ai-backend-api@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/catalog-backend-api@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/embed-backend-api@1.0.1
  - @checkstack/embed-common@1.0.1
  - @checkstack/gitops-backend-api@1.0.1
  - @checkstack/gitops-common@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/backstage-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: The Backstage setup page works on one provider that you choose once, and says what it will do.

  - Team sync applies exactly the plan you previewed. When the catalog or the teams changed since, nothing is applied and you preview again.
  - Identity matching shows people by account name, and the matches belong to the method you chose.
  - The import preview lists only systems that really change, and counts the rest as up to date.
  - The provider form lets you choose teams by name, one line per Backstage group.
  - The links are a list like every other list, and all of it fits a phone.

  BREAKING CHANGES:

  - `backstage.previewTeamSync` returns a `previewId`, and `backstage.applyTeamSync` requires it. Pass the id of the preview the person saw.
  - `backstage.previewTeamSync` and `backstage.applyTeamSync` return `orphanTeams` with names instead of `orphanTeamIds`.
  - `backstage.confirmIdentityMapping` requires `backstageKey` and `checkstackProvider`. Pass the matching method the preview used.
  - `backstage.previewIdentityMapping` returns `ambiguous[].accounts` with names instead of `ambiguous[].userIds`.
  - `backstage.previewImport` counts unchanged systems in `unchangedCount` instead of listing them under `update`, and names systems instead of giving only their keys.

### Minor Changes

- fe5dedc: The Backstage import is more reliable, and it gives imported systems an owner.

  - An imported system gets the Checkstack team of its Backstage owner, by the team settings of the provider: the team you chose for the group, the team made for the group, else the fallback team. It gets the team once; what you change afterwards stays.
  - A catalog answer that is not a list of entities, or that has an unreadable entity, fails the sync instead of looking like removed systems. Very long titles and descriptions are cut.
  - Names with capital letters now match between Backstage and Checkstack, for components, groups and people.
  - A link whose `checkstack.dev/system-id` annotation was removed or changed in Backstage goes away.
  - A rejected link no longer feeds the Checkstack widgets on the component's page.

- fe5dedc: Deleting a catalog system now removes its Backstage component links (`backstage_entity_links`, annotation, imported and ignored rows) via the `catalog-system` entity tombstone, delivered once per cluster. A guarded forward-only migration removes the dangling rows that accumulated before (a no-op where the catalog schema does not exist). `@checkstack/backstage-backend` now depends on `@checkstack/automation-backend` and `@checkstack/catalog-backend-api`.
- fe5dedc: Read Backstage group membership from the catalog's `hasMember` relations as well as `spec.members`.

  The team sync only read a Group's `spec.members`, which a catalog that declares membership on its users (`User.spec.memberOf`, the shape Backstage's own examples and most org providers use) never sets, so those groups synced to empty teams. A group's members are now the union of `spec.members` and its `hasMember` relations. Found by running the Backstage plugins against a live Backstage.

  Also export `backstageSetupRoutes` (the route map of Settings > Organization > Backstage setup), so the page is part of the route model like every other settings page.

- fe5dedc: Backstage component-to-system linking on the Checkstack side (phase P1a).

  - `@checkstack/backstage-common`: the `backstageContract` (report a link, list the review, reject/restore a claim, accept a suggestion, read one claim), the review schemas, and the Backstage links settings page under Organization.
  - `@checkstack/backstage-backend`: the persisted component-to-system link store with the audited ignore list (new migration), the review/reject procedures, and the entity-link provider the embed platform resolves `embed.resolveEntityLinks` through (annotation links scoped per viewer, name suggestions never applied automatically).

- fe5dedc: Backstage import, team sync, identity linking and the link review fixes (phase P2).

  - `@checkstack/backstage-common`: the `backstage` import provider config form and pure import logic (allow-list selection, the folded entity name from `backstage:<namespace>/<kind>/<name>`, the synthesized System manifest, the dry-run plan); the team-sync dry run (never removes a manual member); the identity decision logic (only the OAuth connect is proven, same-IdP and directory matches are vouched, an ambiguous directory key never links) with the identity audit-log entry schema; the readable link source (`describeLinkSource`) and the pinned "Reject link" glossary.
  - `@checkstack/backstage-backend`: the `backstage` GitOps provider type and catalog scraper, registered through `gitopsProviderTypeExtensionPoint` (provenance, ownership, the sync lock and orphan handling are the shared machinery), and the import AI guidance.
  - `@checkstack/backstage-frontend`: the review's "Why" column renders a readable, linked source, and the claim action says "Reject link".

- fe5dedc: Backstage team sync, identity mapping and the admin setup page (phase P2b).

  - `@checkstack/backstage-common`: the team-sync additions (`buildTeamGroups`, `normalizeMemberRef`, the existing team id and a summary on a plan entry), the identity-mapping dry-run schemas, and the procedures `listImportProviders`, `previewImport`, `previewTeamSync`, `applyTeamSync`, `previewIdentityMapping` and `confirmIdentityMapping`, plus the `backstageSetupSettingsPage` (Settings > Organization > Backstage setup).
  - `@checkstack/backstage-backend`: the team sync is persisted (which teams the import manages and which members it added, two new tables) and applied by the import sync worker through the `gitops.sync.providerCompleted` hook; the identity mapping confirms a match as a `vouched` identity in the existing personal-identity store and writes to the existing identity audit log. The admin setup page wires all three dry runs.
  - `@checkstack/backstage-frontend`: the Backstage setup page (import preview, team sync, identity matching), each a dry run with a confirm before it is applied.

- fe5dedc: Backstage setup review fixes (phase P2c).

  - `@checkstack/backstage-common`: imported systems get a DISPLAY name from the entity (`metadata.title`, else `metadata.name`); the dry-run plan carries it as `systemName` and the stable folded provenance key separately as `systemKey`. The import provider config gains `displayName` and `groupTeamMap`, with `backstageProviderName` deriving the picker name (configured name, else the catalog host). The team-sync plan names how each target team was chosen (`mappingSource`), and the apply result lists the `unresolvedMembers`. `listImportProviders` returns a `name`; `previewIdentityMapping` and `confirmIdentityMapping` take a `method` (`directory` or `same-idp`), and the known key lists (`BACKSTAGE_DIRECTORY_KEY_OPTIONS`, `BACKSTAGE_SAME_IDP_SUBJECT_KEYS`) back the pickers.
  - `@checkstack/backstage-backend`: the provider picker gets a readable name, the team sync carries the admin group-to-team map into the plan and records an identity audit entry (`team-sync-applied`) with the acting admin on every apply, and the identity mapping runs and confirms both the directory-key and the same-IdP methods (the latter labelled "matched by the same sign-in provider").
  - `@checkstack/backstage-frontend`: the setup page follows the v6 mockup. The provider picker shows the name with the URL as secondary text. The import plan shows the display name with the stable key below it. The team sync explains the unresolved members inline. The identity section has the Connect button / Same SSO / Directory key method cards, labelled key pickers, tone-by-value count chips (zero is neutral) and one inline status line per section instead of stacking toasts. It now depends on `@checkstack/auth-common` for the sign-in provider list.

- fe5dedc: Add instance-scope embed widgets. A widget declaration and descriptor gain an optional `scope` (`viewer` or `instance`), `resolveWidgetData` takes an optional `filter` (`groupId`, `mineOnly`), and the pure `decideInstanceWidgetAccess` decides instance widgets (a caller who may read no system is denied, a filter that matches nothing is an honest empty result, capped at `INSTANCE_SYSTEM_CAP`). `defineEmbedWidget` accepts `scope` and `isTruncated`, which the platform lifts into the envelope's `truncated` flag, and `chunkIds` helps widgets read in bulk-sized chunks. The Backstage entity-link provider resolves instance scope from the caller's own catalog access and applies the filter.
- fe5dedc: Fix a leak in the embed widgets and add environment and system names to the instance widgets. A widget's `resolve` context now carries the viewer's own `userClient` next to the service `rpcClient`, plus `systemNames`, the resolved `environmentId` and the request `filter`. The widgets read record data through `userClient`, so the owning plugin's own read filter applies exactly as in Checkstack's UI (a team-private incident or maintenance window, a problem kind the viewer may not read, a health check or dashboard they cannot open); previously the service client exempted every per-record filter and a viewer of a readable system saw them. A guard test fails when a widget reads with `context.rpcClient`. The entity-link provider resolves the request's environment name to an environment id and narrows the instance systems to it (an instance with no environment of that name is not narrowed), and supplies the readable systems' names.
- fe5dedc: Backstage link P6 fixes: the annotation-link reporter, the identity-mapping
  service scope, the home-widget identity resolution and the link-source
  allow-list.

  - `auth.listUserIdentityFacts` now admits the `backstage` service, and a scope
    refusal is no longer swallowed as "no accounts" (a refusal surfaces loudly).
  - The Backstage backend reports every entity carrying `checkstack.dev/system-id`
    as an annotation link, on a schedule and after every catalog sync; systems an
    import created get an `imported` provenance link. The provenance read pages
    with the pagination contract's maximum (100) instead of asking for 500 in one
    request, which the contract rejected at runtime so the post-sync hook stored no
    imported link. A `home` widget resolves the
    viewer's "my systems" from their Checkstack identity (the systems their teams
    own or edit, plus the systems they follow, intersected with what they can
    read) instead of a non-existent link on their user entity ref.
  - The automatic post-sync team sync writes a `team-sync-applied` identity audit
    entry with the `service:backstage` actor, exactly like the manual apply.
  - `confirmIdentityMapping` re-runs the plan and drops a match the matcher would
    call ambiguous, so "ambiguous never links" holds at write time.
  - A link location and its rendered source URL are scheme-checked
    (`http`/`https`/`mailto`) at write and at render.
  - `backstageIdentityAuditEntrySchema` (dead, with an action enum that did not
    match the real audit actions) is removed.

- fe5dedc: GitOps 1.0 contract freeze: a new `@checkstack/gitops-backend-api` package holds everything a contributor imports, and repository hosts become plugins.

  - New `@checkstack/gitops-backend-api`: `entityKindExtensionPoint` and its narrow handle `GitOpsKindExtensionPoint`, the definition types (`EntityKindDefinition`, `EntityKindExtensionDefinition`, `ReconcileContext`, `KindDocsInput`, ...), `gitopsProviderTypeExtensionPoint` with `GitOpsProviderType`, the `Scraper` types and `gitopsHooks`. Kinds' docs, label and descriptions take `Text`. `ReconcileContext.logger` is the platform `Logger`.
  - New plugins `gitops-github` and `gitops-gitlab` (`@checkstack/gitops-github-backend`, `@checkstack/gitops-gitlab-backend`) contribute the GitHub and GitLab provider types, their scrapers and their own source-link builders. The platform ships no built-in host.
  - A provider type declares its `icon` (any `IconName`, including the `Github`/`Gitlab` brand marks) and its own `sourceUrl`; the provider list returns `typeIcon`. `ProviderTypeIcon` no longer hardcodes hosts.
  - Provider type ids are plugin-qualified (`gitops-github.github`, `gitops-gitlab.gitlab`, `backstage.import`). The new gitops migration `0007` rewrites stored provider rows and adds `providers.config_version`; a provider type may declare `storedConfig` (a `Versioned`) and rows older than its version are migrated on read. A duplicate type throws naming both plugins and a type leaves with its plugin.
  - An extension namespace that shadows a field of the base kind's own spec now throws instead of silently replacing the field.

  BREAKING CHANGES:

  - `@checkstack/gitops-backend` exports no contract any more: `entityKindExtensionPoint`, `gitopsProviderTypeExtensionPoint`, `gitopsHooks`, `GitOpsProviderType`, `GitOpsProviderPreviewArgs` and the re-exported definition types moved to `@checkstack/gitops-backend-api`.
  - `EntityKindRegistry` (gitops-common) is replaced by `GitOpsKindExtensionPoint` in `@checkstack/gitops-backend-api`; `EntityKindDefinition`, `EntityKindExtensionDefinition`, `ReconcileContext`, `KindSpecIssue`, `KindDeleteFn`, `KindDeletion` and `SpecSchemaDocumentation*` left gitops-common.
  - `gitopsProviderTypeExtensionPoint.registerProviderType(type)` is now `register(type)`; the stored provider type id is `<pluginId>.<id>`. `GitOpsProviderType.secretFields` is removed (secret fields are read from the form's `secret` fields), `label` and `description` are `Text`, and `preview` returns a plan object.
  - `deriveSourceUrl`, `githubProviderForm` and `gitlabProviderForm` are removed from `@checkstack/gitops-common` (each host plugin owns its form and link builder). `providerTypeInfoSchema` gains `icon`; `listProviders` gains `typeIcon`.
  - The `Scraper` types left `@checkstack/gitops-backend`.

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

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Always clean up after a deleted system: its checks, SLOs, dependencies, dashboards, on-call attachments and stream links are removed even when the instance stops right after the delete. Plugins subscribe with the new `onCatalogResourceDeleted`.
- fe5dedc: A GitOps sync no longer removes objects because a file could not be read.

  When a repository or file cannot be read, a file list is cut off, a Checkstack file is not valid YAML, or Backstage answers with something unexpected, the sync applies everything else and removes nothing. The provider shows what is wrong as its sync error. A YAML file with an unknown alias or a circle of references no longer stops the whole sync.

  Names and texts with characters outside ASCII arrive unchanged from GitHub, and the private repositories of a GitHub user are found when the token belongs to that user.

  A very large GitHub repository whose file list GitHub cuts off is read folder by folder, entering only folders the path pattern can match. A file over 1 MB that has nothing to do with Checkstack no longer holds back a sync. A descriptor file over 1 MB, from GitHub or GitLab, is not applied; the sync error asks you to split it.

  For plugin authors: `Scraper.discoverFiles` returns `{ files, unread }`, where `unread` lists what could not be read.

- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Add migration `0004_dedupe_synced_teams`: delete the empty duplicate teams the old automatic team sync created (same name, trimmed and case-insensitive, among names the import manages). The oldest team of a name is kept; a duplicate that has members, managers, grants, owned resources, team channels or follows, a call flow or an escalation target is kept and logged. The binding of a deleted team moves to the kept team.
- fe5dedc: Backstage team sync: a catalog sync no longer creates or changes teams; teams are created only by the explicit Apply sync. Applying is idempotent and serialized per provider across pods (advisory lock), a group is bound to one team (unique provider + group ref, with a migration that keeps the oldest binding of any existing duplicates), and an existing team with the same name is adopted instead of duplicated. Existing duplicate teams stay (their data is untouched) and can be deleted in Teams.
- fe5dedc: GitOps manifests now use `apiVersion: checkstack.dev/v1`, and the part before the `/` is the **namespace** of a kind. Objects are identified by namespace, kind and `metadata.name`, so a plugin's kind can reuse a name such as `System` without colliding with Checkstack's. Every reference names the `apiVersion` of its target.

  The former spelling (`checkstack.io/v1`, `checkstack.io/v1alpha1`, or a reference without `apiVersion`) is deprecated. Objects that are already synced keep syncing without a change and show a warning that names each place and what to write. New objects written that way are rejected by the sync, **Validate YAML**, `gitops.validateManifest` and the AI tools. An object that has synced in the current form is held to it.

  Existing data is migrated automatically. A kind outside Checkstack's namespace shows its namespace in the UI and has its JSON Schema at `/api/gitops/v1/schemas/<namespace>/<Kind>.json`.

  BREAKING CHANGES:

  - A reference is `{ apiVersion, kind, name }`; `entityRefSchema` and `extractEntityRefs` require `apiVersion`.
  - `entityRefTo(kind)` is now `entityRefTo({ apiVersion?, kind })`.
  - `ReconcileContext.resolveEntityRef` requires `apiVersion`; pass the reference's own.
  - `CHECKSTACK_API_VERSION` is `checkstack.dev/v1`.
  - A third-party plugin cannot register a kind in `checkstack.dev`, `checkstack.io` or a subdomain of them. Use a domain of your own. Its kind names no longer have to differ from Checkstack's.

- fe5dedc: Messages, lists, exports, automation templates and assistant answers no longer show a record's id when its name cannot be read; they say "Unknown system" (user, team, stream and so on) instead.
- fe5dedc: Answers of other servers are limited in size: 32 MiB by default in every shared
  client, with a larger limit for a Backstage catalog and package metadata. New
  `boundedFetch` and `createBoundedFetch` in `@checkstack/backend-api`.
- fe5dedc: `EntityLink` carries the link's readable source: `source` (for example "catalog-info.yaml in acme/payments") and, when the location is a URL, `sourceUrl`. The Backstage entity-link provider fills them from the stored link's location with `describeLinkSource`, so a host shows "Linked to Payments API by annotation in catalog-info.yaml in acme/payments" instead of a raw `url:` location. Both fields are optional and absent for a suggestion.
- fe5dedc: Clearer failures, and small fixes to what plugins build on.

  - A failed database query is logged with its reason, and a rejected request names the field that was wrong.
  - A system's Overview no longer stays blank for eight seconds because of one card that does not report its state.
  - Switching the cache backend is saved before it takes effect, so a failed save leaves every server on the old one.
  - A readiness probe that hangs is reported as failed after five seconds.
  - The id of a request (`x-correlation-id`) follows it into other plugins. An id that is not a plain token of at most 128 characters is replaced.
  - Refreshing a read you may not see, or that is switched off, sends nothing.

  BREAKING CHANGES:

  - `instanceAccess: { by: "id", param }` is now `{ by: "id", idParam }`, the name every other mode uses.
  - `useInitOnceForKey` takes one object: `{ value, key, onInit }`.
  - `<Tip>` and `<TipBanner>` require `gate`.
  - `CORRELATION_ID_HEADER` is exported by `@checkstack/common`, not `@checkstack/backend-api`.
  - `enabled` of a gated query is a boolean; a function never worked.
  - A `clear` problem report no longer needs `severity`.

- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: The scheduled Backstage link update reports every provider even when one of them cannot be read, and then fails with the providers that did.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [b70153d]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
- Updated dependencies [b70153d]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/catalog-common@3.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/gitops-common@1.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/ai-backend-api@1.0.0
  - @checkstack/backstage-common@1.0.0
  - @checkstack/embed-common@1.0.0
  - @checkstack/embed-backend-api@1.0.0
  - @checkstack/catalog-backend-api@1.0.0
  - @checkstack/gitops-backend-api@1.0.0
