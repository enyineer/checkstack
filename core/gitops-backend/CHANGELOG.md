# @checkstack/gitops-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ai-backend-api@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/command-backend-api@1.0.1
  - @checkstack/gitops-backend-api@1.0.1
  - @checkstack/gitops-common@1.0.1
  - @checkstack/notification-backend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/problems-backend-api@1.0.1
  - @checkstack/problems-common@1.0.1
  - @checkstack/queue-api@1.0.1
  - @checkstack/secrets-backend@1.0.1
  - @checkstack/secrets-backend-api@1.0.1
  - @checkstack/secrets-common@1.0.1
  - @checkstack/tips-backend-api@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Every registry is built on the owned registry: duplicate ids throw naming both plugins, spoofed namespaces are rejected where contributors pass qualified ids (embed, status-page, command, problems, tips, dashboards), and an uninstalled plugin's contributions are removed.

  BREAKING CHANGES:

  - A duplicate registration now throws instead of overwriting or keeping the first (queue and cache backends, secret backends, storage adapters, auth strategies, readiness probes, satellite capabilities, status-page widgets, voice engines, AI system scope, health-state provider, template filters).
  - Integration providers implement `testConnection({ config })` and return `ConnectionTestOutcome`.
  - Registry classes take `{ ..., owner }` object arguments; the extension point handles are unchanged.

- fe5dedc: GitOps manifests now use `apiVersion: checkstack.dev/v1`, and the part before the `/` is the **namespace** of a kind. Objects are identified by namespace, kind and `metadata.name`, so a plugin's kind can reuse a name such as `System` without colliding with Checkstack's. Every reference names the `apiVersion` of its target.

  The former spelling (`checkstack.io/v1`, `checkstack.io/v1alpha1`, or a reference without `apiVersion`) is deprecated. Objects that are already synced keep syncing without a change and show a warning that names each place and what to write. New objects written that way are rejected by the sync, **Validate YAML**, `gitops.validateManifest` and the AI tools. An object that has synced in the current form is held to it.

  Existing data is migrated automatically. A kind outside Checkstack's namespace shows its namespace in the UI and has its JSON Schema at `/api/gitops/v1/schemas/<namespace>/<Kind>.json`.

  BREAKING CHANGES:

  - A reference is `{ apiVersion, kind, name }`; `entityRefSchema` and `extractEntityRefs` require `apiVersion`.
  - `entityRefTo(kind)` is now `entityRefTo({ apiVersion?, kind })`.
  - `ReconcileContext.resolveEntityRef` requires `apiVersion`; pass the reference's own.
  - `CHECKSTACK_API_VERSION` is `checkstack.dev/v1`.
  - A third-party plugin cannot register a kind in `checkstack.dev`, `checkstack.io` or a subdomain of them. Use a domain of your own. Its kind names no longer have to differ from Checkstack's.

- fe5dedc: One init phase and scoped extension-point handles for backend plugins.

  BREAKING CHANGES:

  - `env.getExtensionPoint(ref)` returns a handle bound to the calling plugin and may only be used from `init` (or later); calling it in `register()` throws. Calls made before the owner registers are buffered and replayed in order.
  - Extension-point registrations take ONE argument. The trailing `pluginMetadata` parameter is removed from every `register*`, `add*`, `contribute` and `registerKind*` method; the owner receives the contributing plugin from its factory.
  - `env.registerExtensionPoint(ref, ({ plugin }) => handle)` registers a per-contributor factory.
  - `init` may return a value that `afterPluginsReady` receives as `initResult`. Replace module-level holders with it.
  - `registerSearchProvider` from `@checkstack/command-backend` is now `searchProviderExtensionPoint`.
  - Subscription specs are declared once in `init` via `notificationSubscriptionExtensionPoint.registerSubscriptionSpec(spec)`. `env.registerSubscriptionSpecs` and the RPC `registerSubscriptionSpec` call are removed.
  - `rpc.implement` / `implementContract(contract)` returns the oRPC builder with correlation and auth middleware applied; `autoAuthMiddleware` and `correlationMiddleware` are no longer exported.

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

### Minor Changes

- fe5dedc: Declare capabilities for automation, integration, telemetry, logstream, metricstream, tracestream, satellite, gitops, script-packages, secrets and Jira (`src/capabilities.ts` in each `*-common`, registered with `env.registerCapabilities` in each backend), each with a test that validates the registry and checks every access rule is claimed.

  Scale and storage notes: no new state; capabilities are static declarations.

- fe5dedc: GitOps keeps track of the objects it created.

  - A change to a document is always noticed, also in a file with comments around the `---` separators.
  - An unchanged file is applied again when an object it references was deleted and created again, so links and assignments come back. An SLO on a health check that was created again measures the new one and keeps its history.
  - When a part of a file fails after its object was created, the next sync continues with that object instead of creating a second one.
  - When two files of one provider declare the same object, it keeps following the file it comes from, and the sync error names the other file. That also holds while its own file cannot be read or has a mistake in it.
  - When you delete a provider and add its repository again, or a file comes back whose object you kept, GitOps continues with the existing objects.
  - A health check that was deleted outside GitOps is created again when its file is applied.

- fe5dedc: SLO, anomaly, status page, automation run and GitOps changes now emit the system hub and triage change signal, so the system page and Home refresh live.

  - SLO and anomaly relay their domain signals through `withSystemSituationRelay`.
  - New platform hooks `statusPageHooks.systemReferencesChanged`, `automationHooks.runChanged` and `gitopsHooks.syncEventRecorded`; catalog adapts them in `createPlatformChangeContributors()` (catalog-backend now depends on status-page-backend).
  - Automation actions that write maintenance through the entity handle now invalidate the cache and broadcast `maintenance.updated` (`MaintenanceActionDeps.onChanged`).

- fe5dedc: GitOps provider JSON config (Backstage import, phase P2).

  - `@checkstack/gitops-backend`: a provider type may declare config fields beyond the shared columns; they persist in a new JSON `config` column (migration), with any field the type names in `secretFields` encrypted at rest. The sync worker hands the decrypted config to the scraper. Existing providers and stored rows migrate unchanged.
  - `@checkstack/gitops-common`: `parseProviderConfig` returns the type-specific extras and secret fields; `listProviders` returns the non-secret config; `DELETION_POLICIES` is exported.

- fe5dedc: GitOps provider preview, runtime config and a post-sync hook (phase P2b).

  - A provider type may declare a `preview` dry run; the new `gitops.previewProviderSync` procedure runs it with the same runtime config (and decrypted secrets) a real sync uses and returns a readable plan. A type without a preview reports `supported: false`.
  - `gitops.getProviderRuntimeConfig` (service) returns a provider's runtime config with secrets, so a provider's own post-sync work never needs a secret to leave the plugin.
  - `sourceUrl` now also receives the provider's `target` and non-secret JSON config, so a type whose host is not derivable from the repository (a Backstage catalog) can build the deep link from its configured base URL.
  - The new `gitops.sync.providerCompleted` hook fires after a successful sync so a provider can run post-sync work once per provider.

- fe5dedc: GitOps repository provider types are a registry. GitHub and GitLab are built in, and a plugin can add a provider type through `gitopsProviderTypeExtensionPoint`. Each type brings its own config form, served by the new `listProviderTypes` procedure. The provider editor renders that form:

  - the sync interval is a duration field (at least 1 minute);
  - the access token is a write-only secret you can keep, replace or clear;
  - errors show inline on their field.

  `createProvider` and `updateProvider` take `{ type, config }` and `{ id, config }`. The config is validated against the type's form (also in the AI dry run), and an update replaces the whole config, so a cleared optional field is actually cleared. `listProviders` reports `hasAuthToken`.

  The provider `type` column becomes text through a forward-only migration; stored values are unchanged.

  `gitops-common` adds `toGitOpsSpec`, which derives a GitOps kind's spec schema from the form that also drives the editor and the contract. `backend-api` adds `configValidationError`, a `BAD_REQUEST` error whose issues the frontend maps onto form fields.

- fe5dedc: Adds the manifest validator (same rules as a sync, every issue with path, line and fix), the kind `validate` hook shared with the reconciler, `getKind`/`getKindVariant`/`validateManifest` procedures, public JSON Schemas at `/api/gitops/v1/schemas`, the "Writing GitOps files" AI guidance section and the `validateKindDocs` test helper.
- fe5dedc: GitOps provenance is scoped by provider, syncs are serialized across pods, and provenance is shown only to people who can read the object.

  - Each object belongs to one provider. A provider that declares a kind and name another provider already manages gets a conflict error on that document; it never reconciles into, or later deletes, the other provider's object. A forward-only migration adds the unique indexes and first resolves duplicate rows left by earlier concurrent syncs (the objects are kept).
  - Two syncs of the same provider never run at once, across pods (Postgres advisory lock); a run that finds one in progress is skipped. Claiming a new name is serialized across providers, so two repositories creating the same name at once produce one object and one conflict.
  - `getProvenance`, `listProvenance`, `listSyncedProvenance`, `listProvenanceEvents` and the provenance facts of `validateManifest` return only objects the caller can read (each kind's read rule, globally or through a team grant), filtered before paging. Holders of `gitops.provider.read` still see everything.
  - Entity references must use the kind their field expects (`entityRefTo(kind)`, used by `toGitOpsSpec`); a reference to another kind is a validation error instead of a wrong id.
  - `EntityKindDefinition` gains `readAccess`, the read rule of the managed object.
  - `confirmOrphanDeletion` on an orphan that was never created no longer fails with a server error.

- fe5dedc: GitOps kind names stay unqualified, but first-party names are reserved. The plugin loader sets `PluginMetadata.firstParty` from the package it loaded (a plugin cannot set it itself). A third-party plugin cannot register a kind named like a first-party kind (same name or a lookalike), may extend any kind only under its own namespace (its plugin id, optionally followed by a hyphenated suffix), and cannot use a namespace that reads like a first-party namespace or equals a field of the kind's own spec. A name a first-party plugin claims after a third-party plugin took it goes to the first-party plugin and the host logs a warning.
- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Add GitOps sync history: a new `provenance_events` table (migration) records when a managed entity was created, updated or deleted from its repository and when a sync failed. A resync of unchanged content is never recorded, and a failure retried every interval is recorded once until its content or error changes. Each entity keeps its newest 50 events (pruned on append). Recording history never fails a sync. New read `gitops.listProvenanceEvents({ kind, entityIds, limit, before? })` (default `provenance.read` rule, AI-exposed) returns it newest first; the system hub uses it for recent changes.

  State and scale:

  1. Where does the state live? The new `provenance_events` Postgres table, written by the reconciler next to the `provenance` row.
  2. Same answer on every pod? Yes: reads go to the shared table.
  3. Duplicated? No: `provenance` keeps the current state, `provenance_events` the append-only history.

- fe5dedc: GitOps, Integrations, Announcements, Plugins, Satellites, Script packages and Developer tools settings pages.

  - GitOps (`/settings/gitops`): Providers and Sync status tabs. GitOps secrets are managed on Settings > Secrets; `/gitops/secrets` redirects to `/settings/secrets?usedBy=gitops`.
  - Developer tools (`/settings/developer`): the API reference plus the GitOps kind registry as a section (`/settings/developer/kind-registry`, from `/gitops/kinds` and `/settings/kind-registry`).
  - Script packages: Packages and Sandbox are tabs of one page (`/settings/script-packages`, `/settings/script-packages/sandbox`).
  - Plugins, Integrations, Satellites and Announcements are registered through settings descriptors and use `SettingsPageLayout`.

  BREAKING CHANGES:

  - The GitOps page no longer has a Secrets tab (`SecretList`, `SecretEditor` and `SecretRotateDialog` were removed); manage secrets on Settings > Secrets. `/gitops/secrets` redirects to `/settings/secrets?usedBy=gitops`.
  - `@checkstack/gitops-common`: `gitopsRoutes.routes.providers`, `.status` and `.secrets` are removed. Use `gitopsRoutes.routes.home` (`/settings/gitops`) or `gitopsRoutes.routes.section` with `{ section: "providers" | "status" }`. The old `/gitops/providers`, `/gitops/status` and `/gitops/secrets` URLs redirect.
  - The kind registry moved to `/settings/developer/kind-registry` (`gitopsRoutes.routes.kinds`); the old `/gitops/kinds` and `/settings/kind-registry` URLs redirect.
  - Script sandbox is no longer a separate sidebar entry (a tab of `/settings/script-packages`).

- fe5dedc: Report platform trouble as admin-only problems; holders of the read rule are told without a follow.

  - `telemetry.source-failing`: opens at the third failed pull in a row, recovery 5 min or the pull interval.
  - `gitops.sync-failing`: one problem per provider, recovery 15 min or the sync interval.
  - `queue.lag`: checked every 60 s by a new job; warning or critical by the lag thresholds; `QUEUE_LAG_CHANGED` is broadcast when the severity changes.
  - `script-packages.vulnerability`: one problem per package and advisory at or above moderate severity, closed when an audit no longer finds it. Replaces the transactional "new vulnerability" notification and its delta suppression.

  Upgrade notes (not a breaking change to any package API):

  - `script_package_audit_advisory.notified` is dropped (migration `0003`); the problem lifecycle de-duplicates now. Each advisory still present notifies its holders once more after the upgrade.
  - `computeAuditDelta` and the `getUserIds`, `filterManagers` and `notifyUser` audit runner dependencies are removed; pass `reportFindings` instead.

- fe5dedc: Problem stories for the platform kinds. Every report and close of "Queue lag", "Satellite offline", "Script package vulnerability", "GitOps sync failing", "Automation failing", "Automation problem" and "Webhook deliveries failing" now carries a plain-language story: a headline that names the real subject (for example "Automation 'Page on-call for checkout' failed 3 times in a row at step 'Send Slack message'"), findings named after the failing thing with human field names and units, stable ids, and links (subject, "Open run" / "Open GitOps provider" / "Open satellite" / "Open queue settings", related). Each owning frontend plugin registers a story link resolver for its namespace (`queue`, `satellite`, `script-packages`, `gitops`, `automation`) that hides links the caller may not read.

  - Automation: a failed run's story names the failed step by its action display name and counts the failed runs in a row.
  - GitOps: the problem title, summary and notification now use the provider type's display name ("GitHub acme/infra") instead of the raw provider type id; the evidence records it as `typeLabel`.
  - The evidence renderers of old problems no longer show plugin ids (the GitOps provider type, the automation trigger event id).

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Problems contract frozen for 1.0: object arguments, versioned stored shapes, one verb per extension point and a durable system-deleted hook.

  BREAKING CHANGES:

  - New package `@checkstack/problems-backend-api` carries the contributor contract; `@checkstack/problems-backend` no longer exports `problemsExtensionPoint`, the handle and notify types or `deferProblemKind` (no re-export). Import them from `@checkstack/problems-backend-api`. `problems-backend` keeps only its `/testing` harness.
  - `problemsExtensionPoint` (four verbs) is split into `problemKindExtensionPoint`, `problemLinkTypeExtensionPoint` and `problemMuteSourceExtensionPoint`, each with the single verb `register`: `register({ kind, notify })`, `register({ linkType, onProblemEvent })`, `register({ source })`.
  - `provideSystemDeletions` and the registry seam behind it are removed. Problems subscribes to the new durable `catalogHooks.systemDeleted` hook.
  - `defineProblemKind({ plugin, ... })` and `defineProblemLinkType({ plugin, ... })` take one object (the plugin metadata was positional). `key` and `evidence` are `Versioned` (wrap the old zod schema in `new Versioned({ version: 1, schema })`); `label`, `description` and the link type label and mute source `noun` are `Text`. New optional `dedupeKey(key)` override documented as stable for the life of a kind; the default stays the canonical JSON of the key, so stored dedupe keys are unchanged.
  - `ProblemKindHandle.findActiveMany` returns a `Map` keyed by dedupe key instead of an index-aligned array, and the handle gains `dedupeKeyOf({ key })`.
  - `deferProblemKind({ kind, notify, limits })` and `registerOn({ extensionPoint, logger })` take objects. The test harness: `createInMemoryProblems({ kind, notify, now?, defaultFollowerUserIds? })` and `createProblemsTestEnv(...).extensionPointsFor({ pluginId })` returning `{ kinds, linkTypes, muteSources }` (was `extensionPointFor`).
  - `ProblemKind.key` / `.evidence` are `Versioned` objects: use `kind.key.schema` to parse a current-version value; `ErasedProblemKind` gains `keyVersion`, `evidenceVersion`, `readKey`, `readEvidence` and `migrateEvidence`.

  Also: `catalogHooks.systemDeleted` (`catalog.system.deleted`) and `groupDeleted` (`catalog.group.deleted`) are emitted once per cluster from the entity tombstones; `catalogHooks.environmentDeleted` has the id `catalog.environment.deleted` (the old `catalog.environment.removed` queue is drained too through the new `Hook.legacyIds`); `Hook` gains `version`, `description` and `legacyIds`; `core.plugins.ready` and `core.accessRules.registered` payloads are real serializable schemas.

  Stored data survives: a new migration adds `problems.key_version` and `problems.evidence_version` (default 1, matching every existing kind). A stored key or evidence of an older version is migrated when it is read (notify, the problem page, the trigger payload) and evidence is migrated forward when a report at a newer version arrives.

- fe5dedc: Admin screens say what things are, not how they are stored.

  - The Plugins and About pages list features by their readable title, with package names and versions behind a disclosure. A new test fails if a package name or "monorepo" shows outside it.
  - Secret detail validates the name before any request and shows "not found" for an invalid one. Secrets, backend setup and the phone layout use plain words.
  - The offline bundle dedupes artifacts, shows the owning feature, a readable size and a title for every row.
  - MCP settings, sessions, users, roles, teams, applications and sign-in copy are plain language. The sessions list is capped, people cannot be given the Applications role, and AI agent setup explains itself when MCP is off.
  - GitOps provenance shows entity titles and kinds (new nullable `entityTitle` column, backfilled on the next sync) and plain deletion-policy labels.
  - The command palette uses each page's own icon, hides repeated context and hides keyboard hints on touch screens.
  - Password fields get a show/hide toggle. Appearance motion and settings section links behave consistently.

- fe5dedc: Secrets become team-scoped, get a rotation policy and show where they are used.

  - `secrets.secret` is team-scopable (keyed by secret name). New `createSecret` (optional owner `teamId`); `setSecret`, `updateSecretPolicy`, `markSecretRotated` and `deleteSecret` authorize per secret; list reads are type-scoped. Grants and policy rows are removed when a secret is deleted.
  - Per-secret `rotateEveryDays` with `ok` / `due` / `overdue` / `unknown` status, stored in Checkstack's own `secret_policy` table (new migration). Read-through backends such as Vault use Checkstack's recorded `rotatedAt`.
  - New `secretReferenceExtensionPoint`: health checks, automations, integration connections, telemetry sources and GitOps report `${{ secrets.NAME }}` references; `getSecretUsage` lists the ones the caller can see and counts the rest.
  - `getBackendConfig` returns the last connection check (`lastCheck`).
  - The Secrets route declares a team `manageCapability`; Settings > Organization > Secrets is registered as a settings descriptor.
  - GitOps secret procedures are deprecated proxies and excluded from AI exposure.

  BREAKING CHANGES:

  - `deleteSecret` now takes `{ name, force? }` and rejects (CONFLICT) a secret that is still referenced, including references the caller cannot see, unless `force: true`.
  - `setSecret` and `deleteSecret` now authorize against the secret's team grants (`idParam: "name"`); callers without the global `secrets.secret.manage` rule need a grant on that secret.
  - `listSecrets` items gain `rotateEveryDays`, `rotatedAt`, `rotationStatus` and `nextRotationAt`.

- fe5dedc: The preview of a GitOps provider type gets what it manages with its title and last hash, so it can say what really changes.

  BREAKING CHANGES:

  - A provider type's `previewSync` receives `managedEntities` (`GitOpsManagedEntity[]`) instead of `managedEntityNames`.

- fe5dedc: 1.0.0 API sweep of the platform packages (auth, secrets, gitops, integration, notification, automation, ai, announcement, queue, cache, script-packages, plugin manager, api-docs).

  Every caller in the repo (frontends, backends, SDK, screenshots, docs, AI guidance) is updated. Public inputs gained `.max` bounds, `.int().min()` counts and `.describe()` text; `meta.ai` is unchanged except where noted.

  BREAKING CHANGES:

  - auth: `accessRules` is renamed `getMyAccessRules` (REST path `/api/auth/getMyAccessRules`).
  - auth: `deleteUser`, `deleteRole`, `deleteApplication`, `regenerateApplicationSecret` and `deleteTeam` take `{ id }` instead of a bare string.
  - auth: `getEnabledStrategies` no longer returns the legacy `type` field; use `clientFlow`.
  - auth: stricter input bounds (ids max 200, names max 100, descriptions max 500, passwords max 1024, relation and access-rule arrays capped).
  - gitops: removed the deprecated secret proxies `listSecrets`, `createSecret`, `rotateSecret`, `deleteSecret`, `getSecretUsage` and the `gitopsAccess.secret` access rules; use `secrets.*`. Rotating or changing a secret still re-syncs referencing entities through `secretsChangedHook`.
  - gitops-common: removed the `secret-field` compat re-exports; import them from `@checkstack/secrets-common`.
  - integration: `getConnection`, `deleteConnection`, `testConnection` take `{ id }` and `updateConnection` takes `id` instead of `connectionId`.
  - integration: provider info no longer carries `supportedEvents` / `configSchema`; removed the unused webhook subscription, delivery log, event info schemas, signals and status-kind exports from `@checkstack/integration-common`.
  - announcement: `dismissAnnouncement` takes `{ id }` instead of `{ announcementId }`; stricter title (200) and message (5000) limits.
  - pluginmanager: `events` is renamed `listEvents`.
  - notification: removed the unused service procedures `createGroup`, `deleteGroup`, `getGroupSubscribers`, `bulkSubscribe` and the unused schemas for external payloads, preferences and transactional results.
  - ai: `listConversations` takes an optional `{ limit }` (default and max 100/200) and is now bounded.
  - cache: `listEntries` default limit 50 (max 200); queue: `listJobs` default limit 50.
  - api-docs-frontend: removed the deprecated `apiDocsRoutes` re-export; import it from `@checkstack/api-docs-common`.
  - gitops: `listProvenance` is paginated (`limit` 1-100 default 20, `offset`) and returns `{ items, total, limit, offset }` instead of an array; it gained a `kind` filter, and its input is no longer optional. A new `listSyncedProvenance` (not AI-exposed) returns the synced entries for editor lock indicators, capped at 5000 with a `truncated` flag.
  - gitops: provider and provenance string fields are bounded (target 500, path pattern 1000, base URL a URL up to 2000, token 4096, sync interval 60-86400 seconds).
  - integration: `updateConnection` validates the merged config against the provider schema (BAD_REQUEST with per-field issues) and only maps a genuine missing connection to NOT_FOUND; other errors are no longer reported as NOT_FOUND.
  - notification: `markAsRead` and `deleteNotification` take `id` instead of `notificationId`.
  - common: shared `ResourceIdSchema` (`z.string().min(1).max(255)`); every id input in the platform contracts now uses it, so ids longer than 255 characters or empty are rejected.

- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.

### Patch Changes

- fe5dedc: Write a local id at every extension point

  Some extension points asked for `nats`, others for `acme-nats.nats`. Now every one of them takes the local id and the platform adds your plugin id. An id that already starts with your own plugin id is taken as it is, so code that wrote the full id still works. The stored ids are the same as before.

  BREAKING CHANGES:

  - An id with a dot must start with your own plugin id. Any other dotted id is refused at registration, with the plugin and the id in the error.
  - The `contributions.ids` setting of `createExtensionPoint` is `"local"`, `"qualified"`, `"legacy"` or `"given"`. `"either"` is removed.

- fe5dedc: A GitOps sync no longer removes objects because a file could not be read.

  When a repository or file cannot be read, a file list is cut off, a Checkstack file is not valid YAML, or Backstage answers with something unexpected, the sync applies everything else and removes nothing. The provider shows what is wrong as its sync error. A YAML file with an unknown alias or a circle of references no longer stops the whole sync.

  Names and texts with characters outside ASCII arrive unchanged from GitHub, and the private repositories of a GitHub user are found when the token belongs to that user.

  A very large GitHub repository whose file list GitHub cuts off is read folder by folder, entering only folders the path pattern can match. A file over 1 MB that has nothing to do with Checkstack no longer holds back a sync. A descriptor file over 1 MB, from GitHub or GitLab, is not applied; the sync error asks you to split it.

  For plugin authors: `Scraper.discoverFiles` returns `{ files, unread }`, where `unread` lists what could not be read.

- fe5dedc: Changing the server address of a GitOps provider asks for its access token again.

  A stored token is not sent to a new address. People who may use stored secrets can still change the address without entering it.

- fe5dedc: GitHub and GitLab providers keep syncing from the right host while instances of version 0.x still run during an upgrade, also when the first start of the new version stops halfway.

  A plugin can now name migrations that must be committed together, in `drizzle/commit-together.json`. All others are still committed one by one.

- fe5dedc: Harden stored automation step credentials.

  - Changing a step's destination (the **Send webhook** step's URL) while keeping its stored secret now needs the global automation manage permission or `secrets.secret-reference.operate`; otherwise re-enter the secret. This matches the health-check rule.
  - A GitOps `Automation` spec with a literal secret value is still applied, but its sync status shows a warning to move the value to a `${{ secrets.<name> }}` reference. Kinds can report such warnings with the new optional `context.addWarning`.
  - Secret form fields show a stored secret as **Stored secret** with **Replace** and **Clear** instead of the internal marker (`isStoredSecretMarker` in `@checkstack/common`).
  - The AI assistant is told to keep stored-secret markers as they are and to use secret references instead of literal tokens.

- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
- fe5dedc: Register resources with `env.registerResource`: the access rules, the resource resolver and the inheritance edge are declared together, and the read rule id of a resolver is derived instead of repeated. No behaviour change; persisted rule ids, resource types and grants are identical. Catalog group and environment resolvers now also carry a read rule id.
- fe5dedc: Secrets of telemetry sources and GitOps providers that an earlier version stored in the clear (possible for a source or provider type that was installed at runtime) are moved into the secret store or encrypted at the start, and are never returned by a read. Nobody has to open or save them again. A telemetry source update that sends a blank secret keeps the stored one.

  A source, provider or secret backend type whose config holds a secret below the top level is refused when it registers, in every container a schema can use.

- fe5dedc: Jobs that share a worker can be told apart. The list of jobs shows what each schedule works on: "Sync from Git: acme/platform", "Run a health check: API uptime on Checkout (Production)", the automation a schedule starts, and the telemetry source it reads.

  A worker with one schedule per record names them with the new optional `nameSchedules` of `env.registerWorker`.

- fe5dedc: Finish the form refactor wave. The `maintenance.add_update` status change, `dependency.create` impact, `catalog.update_metadata` strategy and `notification.send` importance automation configs now carry enum labels, and `maintenance.set_system` edits its window length with the duration input (stored in minutes as before). `@checkstack/maintenance-common` exports `MAINTENANCE_STATUS_LABELS`. The form guards are strict (no baseline) and also audit actions registered after plugins are ready. The AI docs index reflects the updated forms and fields guide (settings pages, hand-built forms, GitOps specs derived from forms, and the guard list).
- fe5dedc: `deferProblemKind` bounds calls made before the kind is registered: at most 100 wait at once and each waits at most 5 minutes (configurable with `{ maxPending, waitMs }`); a call past either bound is rejected with an error naming the kind instead of hanging. `registerOn` now takes `{ logger }` and logs how many calls waited (warning) and how many were rejected (error), so a report wired before `init` is no longer silent.
- fe5dedc: Team channels now receive notifications about automations, telemetry sources, the queue, GitOps providers and script packages. Each of these targets registers a read-access resolver: automations and telemetry sources are team-scoped (the global read rule, a grant, or the team's own grant), the others are rule-gated (the read rule for people, a vouching manager for teams). Before, team channels failed closed on them and never got those notifications.

  The notification resource access extension point, `principalKey` and the generic `createRuleGatedAccessResolver` / new `createResourceGatedAccessResolver` now live in `@checkstack/backend-api` (re-exported from notification-backend), so plugins below notification-backend can register without a dependency cycle.

- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: Notifications say whether they report that something is over (`stage`), so a channel that leaves recoveries out can tell. Nothing else about these messages changed.
- fe5dedc: Migrated to `defineHook`, branded artifact and entity ids, entity-driven triggers, and `meta.gitops`. gitops-backend provides the lock service the RPC pipeline enforces. No persisted id, trigger, tool name or migration changed.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: Migrate scheduled jobs, queue workers, user cleanup, cross-plugin clients, not-found errors and signal scope to the new plugin helpers. Persisted queue, group, job and signal ids are unchanged.
- fe5dedc: Everything an installed plugin names belongs to its own namespace. The ids built-in plugins stored before this rule (`memory`, `bullmq`, `redis`, the speech library entries) stay valid as they are, so no stored setting changes.

  BREAKING CHANGES:

  - Services have one owner. A plugin cannot provide a service of the platform or of another plugin, and the services and extension points of a plugin that does not ship with the platform start with its plugin id.
  - Queue and cache backends, speech library entries and AI script contexts of such a plugin are `<pluginId>.<id>`.
  - A plugin emits only hooks that start with its own plugin id, plus the shared `core.resource.*` events.
  - A top-level HTTP segment (`registerHttpHandler({ mount })`) starts with `<pluginId>-`.
  - `createOwnedRegistry`: the new id mode `"legacy"` keeps the bare ids of built-in plugins, and `"global"` requires `notNamespaced`.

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

- fe5dedc: Migrate every call site to the one-object queue and cache signatures (`queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `cache.get({ key })` / `set({ key, value, ttlMs })`, `CachedScope.wrap({ key, loader })`, `invalidate({ key })`, `invalidatePrefix({ prefix })`, `onError({ op, error })`) and the matching test fakes. No behaviour change.
- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

- fe5dedc: Run explanations name the systems and environments a filter mentions instead of showing their ids.

  Notifications, triggers and templates say that something "keeps failing" or "keeps coming back" instead of "flapping"; the ids stay the same.

  The grouped systems list orders each group worst first, like the table, and shows its size as "6 systems".

- fe5dedc: Say on the provider when an object could not be synced. Show a manifest section that no installed plugin provides as not applied, and apply it once the plugin is installed. Keep the record of an object that could not be deleted because its plugin is not installed. Only orphaned entries can be dismissed. Editors stay locked for every managed object, whatever its last sync did.
- fe5dedc: Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

  `@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).

- fe5dedc: Scripts, pipelines and SDK clients written for Checkstack 0.x keep working. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) answer the way 0.x did: a renamed procedure is still found, a renamed input field is still understood and a response still holds the fields it had. A procedure whose feature is gone answers `410` with what to use instead. The versioned paths (`/api/<plugin>/v1/...`) are unchanged.

  - New in `@checkstack/backend-api`: the `LegacyApi` type with `legacyRename`, `legacyInputFields`, `legacyBareId`, `legacyOutput`, `legacyWholeList` and `legacyGone`, passed as `rpc.registerRouter({ router, contract, legacyApi })`.
  - A test compares the recorded 0.149.0 contracts with the current ones, so a difference cannot ship without a translation.

- fe5dedc: An upgrade finishes on its own when the database stalls for a moment while the new version starts. Converting stored automations, moving secrets into the secret store, turning subscriptions into follows and similar one-time steps were given up on the first error and only tried again at the next restart. They are now repeated in the background until they succeed.

  - New `runUpgradeStep` in `@checkstack/backend-api` for plugins that upgrade data in `afterPluginsReady`.
  - Copying team access to telemetry sources no longer skips a source for good when it failed once.
  - Encrypting secrets that an older release stored in the clear (GitOps providers, telemetry sources, connection backups, channel, storage and voice settings) is one of these steps. `healStoredConfigs` now throws at the end when a config could not be read for another reason than its content.
  - Deciding which data an installed plugin continues with (after a rename, or when a built-in plugin has its id) is tried again for up to 21 seconds before the plugin's migrations run. When it keeps failing, the plugin does not start and its data is untouched.
  - An installed plugin written for 0.x that fails to start is part of the notice administrators see after the upgrade, also when it declares no supported release. `registerHttpHandler(handler, path)` from 0.x is refused with the new form instead of failing every request.
  - A plugin whose id a built-in plugin took over keeps its configs as well as its tables, and gets both back with a version that has an id of its own.
  - Errors of the config store and the old API are recognized across two copies of `@checkstack/backend-api`, as they appear when an installed plugin brings its own.

- fe5dedc: The cross-provider claim lock now covers only claiming a new name, never the reconcile. The first sync of a new (kind, name) writes a claim (a provenance row that counts as the owner) under the short lock and then creates the object without holding it, so a reconcile that outlasts the lock pool's idle-in-transaction timeout no longer fails after its object was created, and a failed create leaves the claim for the next sync instead of an untracked object. The one-owner index rejects a racing second claim with the usual ownership conflict.
- fe5dedc: A GitOps delete (deletion policy `auto`, or a confirmed orphan) now releases the deleted object's team grants exactly like the API delete. A kind that can delete names the contract procedure the API deletes the same object with (`deleteProcedure`), and the kind registry runs that procedure's declared `deletes` effect after the kind's `delete`. Systems, groups, environments, health checks, SLOs and automations deleted from Git no longer leave team grants behind.

  BREAKING CHANGES:

  - `EntityKindDefinition` is now a type (base interface `EntityKindDefinitionBase` plus `KindDeletion`). A kind with `delete` must also set `deleteProcedure` to its API delete procedure (for example `catalogContract.deleteSystem`); a `delete` without it no longer compiles.

- fe5dedc: Contributes its secret references (GitOps provenance) through `@checkstack/secrets-backend-api` instead of `@checkstack/secrets-backend`.
- fe5dedc: Update `tar` and `minimatch` to releases that fix known vulnerabilities.
- fe5dedc: Labels and descriptions on plugin definitions (routes and IA, settings pages and sections, slots, registry definitions, access resources, rules and capabilities, tour chapters, dashboard blocks, GitOps spec docs) are now `Text`: a plain string or a `MessageRef` made with the new plugin-scoped `defineMessages`. Adds `resolveText`, `resolveOptionalText` and `isMessageRef` to `@checkstack/common` and `useText` / `TextResolverProvider` to `@checkstack/frontend-api`. Consumers (sidebar, breadcrumbs, command palette, settings search, tour, API and AI output) resolve Text; persisted ids and API output stay unchanged. The incident, maintenance, catalog and navigation plugins declare their labels with `defineMessages`. The docs index is regenerated for the new Translatable labels sections.
- fe5dedc: GitOps kind definitions are typed honestly.

  - `EntityKindDefinition<TSpec>` types `TSpec` as the INPUT of `specSchema` (`z.ZodType<unknown, TSpec>`): `reconcile` gets the spec as authored, once the registry checked it against the schema, and a kind parses it when it needs defaults. The registry erases kinds and extensions through one helper each instead of casts.
  - An extension's `reconcile` now gets its namespace value PARSED with its `specSchema`, so schema defaults apply (the reconciler used to pass `System.dependencies` entries without their `impactType` and `transitive` defaults).
  - `validate` hooks get the unvalidated spec (`EntityEnvelope` / `extensionSpec: unknown`), because the manifest validator also runs them on specs the schema rejected. `readLenient`, `readLenientRecord` and `readLenientArray` narrow it. The Healthcheck and dependency hooks use them; a malformed entry no longer crashes the dependency check.
  - The `SLO` kind parses its spec before writing, so partial `burnRateThresholds` get their defaults instead of reaching the service half-filled.

  BREAKING CHANGES:

  - `EntityKindDefinition.specSchema` is `z.ZodType<unknown, TSpec>`, with `TSpec` the authored (input) shape. Type a definition as `EntityKindDefinition<z.input<typeof schema>>` and parse the spec in `reconcile` when you need defaults.
  - `validate` receives `entity: EntityEnvelope` (kinds) and `extensionSpec: unknown` (extensions). Narrow what you read.

- fe5dedc: Queue workers parse every job with a required `payload` zod schema before the handler runs, and event-bus hooks parse every delivery with the hook's `payload` schema before a listener runs. A job is enqueued on one pod and handled on another (possibly a newer release), so its data is now validated instead of trusted.

  A job or hook delivery that does not match its schema is logged with the worker id, queue and job id and moved straight to failed without retries (`UnrecoverableJobError`, honoured by the BullMQ and in-memory queue backends), so a malformed job no longer crashes the handler or causes a retry storm. Every worker in the repo declares its payload schema; schemas accept the shapes older releases enqueued (the health-check job's `environmentId` defaults to `null` for jobs queued before it existed).

  BREAKING CHANGES:

  - `env.registerWorker` requires a `payload` zod schema; the handler and `enqueue` types are inferred from it. Declare `payload: z.object({...})` instead of `registerWorker<T>(...)`.
  - `@checkstack/queue-api` exports `UnrecoverableJobError` / `isUnrecoverableJobError`; a custom queue backend must move such a failure to failed without retrying.

- fe5dedc: The story of a problem carries typed values. A time follows the clock of the reader, and a problem says "getting worse" only when a value says so. The steps of the timeline read as sentences ("Again, 3 times so far", "From warning to critical", "Ada is handling it"). `listProblems` takes `search`, which looks at the title and at the name of the system. A run explanation says which way a measured value breaks its rule (`measured`).

  Problems that are already stored stay readable: a value that was saved as text shows as it is.

  BREAKING CHANGES:

  - A reporter sends a fact as `StoryFactInput`, whose `value` is a `MeasuredValue` or text. A stored `StoryFact` keeps the text in `value` and has the typed value in the new, optional `measured`; `storyFactValue` returns the better one. The values in `StoryDiff` are a `MeasuredValue` or text: show them with `formatMeasuredValue` from `@checkstack/ui`.
  - `StoryDiff.trend` is absent when nothing measured tells whether a problem got worse or better. It was "same" before. Set `worseWhen` on a fact to give it a trend.
  - The `note` of the problem events has new texts. Automations that compare `trigger.payload.note` with an old text need the new one, or better `trigger.payload.severity` and `trigger.payload.flapCount`.
  - The state `flapping` is called "On and off" on screen. The value in the API is the same.

- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: Freeze the notification channel contract for 1.0. The contract moves into the new `@checkstack/notification-backend-api` package: a channel (or any plugin contributing to notifications) depends on it instead of on the whole `@checkstack/notification-backend` plugin, which now exports only its plugin.

  BREAKING CHANGES:

  - `@checkstack/notification-backend` no longer exports anything but its default plugin. `notificationStrategyExtensionPoint`, `notificationAudienceExtensionPoint`, `notificationFollowExtensionPoint`, `notificationResourceAccessExtensionPoint`, `directAcknowledgeServiceRef`, `notificationHooks`, the rich-message helpers (`toRichNotification`, `truncateText`, ...), `postJson`, the webhook egress guards and the markdown converters now come from `@checkstack/notification-backend-api`. The notification types, `defineNotificationStrategy` and the acknowledge and resource-access extension points are removed from `@checkstack/backend-api`.
  - `NotificationStrategy.contactResolution` is open: the closed variant `auth-provider` (which silently behaved like `auth-email`) is removed, and `{ type: "custom", resolve({ user, preference }) }` lets a channel supply the resolution itself. The requirement is part of the type: `oauth-link` requires `oauth`, `identity` requires `personal`.
  - A strategy declares `messageFormat` (required): the open `NotificationMessageFormat` contract (`markdownMessageFormat`, `plainTextMessageFormat`, `htmlMessageFormat`, or its own). `renderSubjectsAsMarkdown({ linkStyle })` and `SubjectLinkStyle` are replaced by `renderSubjectsAsMarkup({ syntax })` in `@checkstack/notification-common`; `markdownToSlackMrkdwn`, `escapeSlackText`, `escapeDiscordText` and `DISCORD_NO_MENTIONS` move into the Slack and Discord plugins. `markdownToHtml`, `markdownToPlainText` and `sanitizeEmailHtml` take an object argument.
  - Capabilities are declared, not inferred from which optional members exist: `capabilities: { digest, interactions, connectionTest, team, personal, oauth, threads, images, urgentPage, requiresPublicBaseUrl, maxBodyLength }`. `defineNotificationStrategy` rejects a flag with no member and a member with no flag. `ErasedNotificationStrategy.definition` is removed.
  - `StrategyOAuthConfig` takes typed objects and may be async: `client({ config })`, `endpoints({ config })`, `parseTokenResponse({ response })` (returns `{ externalId, displayName?, accessToken?, refreshToken?, expiresInSeconds? }`) replace `clientId`, `clientSecret`, `authorizationUrl`, `tokenUrl` and the four `extract*` functions. The unused `encodeState`, `decodeState`, `buildAuthUrl` and `refreshToken` options are removed, as is `createOAuthHandler` and its config types from `@checkstack/backend-api` (the signed-state helpers stay).
  - `NotificationStrategyRegistry.register(strategy, pluginMetadata)` is replaced by `forPlugin({ plugin }).register({ strategy })`; `getStrategy`, `getStrategiesForUser` take an object. A strategy may declare `access: { description, unrestricted }` for its synthesized access rule.
  - `adminInstructions`, `userInstructions`, a team destination's `instructions` and `label`, and `NotificationAcknowledgeAction.label` and its result `message` are `Text` (instructions may be a function of the public base URL).
  - `NotificationAcknowledgeAction.paramsSchema` becomes `params: Versioned<TParams>`: the params are stored with the button for up to a week, so they carry a schema version (new column `notification_interaction_actions.params_version`, default 1; existing handles keep working).
  - `NotificationAudienceSink` gains a required `id` (qualified with the plugin id; claims and logs are keyed by it) and `deliver({ event, signal })` returns an optional `{ delivered }`. Audience dispatch claims move from the sink's resource type to its qualified id (a data migration carries the status-page sink's pending claims over). `AudienceSinkDeliveryError.failedResourceTypes` is now `failedSinkIds`.
  - A resource-access resolver declares `principalKinds` (default `user` and `team`); the platform never hands it a principal of an undeclared kind and treats it as able to read nothing, so a new principal kind cannot break an older resolver.
  - The wire contract drops `auth-provider` from `contactResolution.type` and gains `custom`.

  Added:

  - `testConnection({ config, logger, signal })` (a no-send check returning `ConnectionTestOutcome`, run first by the setup page's test button), `onConfigChanged({ config, logger })` (called on every pod after a save, through the broadcast hook `notification.strategy.config-changed`) and `dispose()` (called when the plugin is uninstalled).
  - `NotificationDeliveryResult.failure`: `"retryable"`, `"permanent"` or `"recipient-gone"`. `NotificationDigestReason` and `NotificationThreadEvent` are open (a channel must not switch on them without a `default`).
  - Every built-in channel declares its `messageFormat` and capabilities; `scripts/notification-channel-contract.test.ts` checks each one.

- fe5dedc: Extensibility 1.0, dashboards / command / usage-reporting / tips contracts.

  BREAKING CHANGES:

  - Contracts moved out of the implementation packages. `searchProviderExtensionPoint`, `CommandDefinition`, `createFilterAccessibleIds` and `FilterAccessibleIds` now come from `@checkstack/command-backend-api`; `usageMetricsExtensionPoint` and its definition types from `@checkstack/usage-reporting-backend-api`; `tourChapterExtensionPoint` from `@checkstack/tips-backend-api`. The old exports of `@checkstack/command-backend`, `@checkstack/usage-reporting-backend` and `@checkstack/tips-backend` are removed (no re-exports); depend on the `-api` package.
  - Command palette: `register({ provider })` is now `register({ providers: [...] })` (a plugin may contribute several; a duplicate id throws naming both plugins). A provider's `search(query, context)` is now `search({ query, context })` with `context = { principal, locale, limit, signal, userAccessRules, filterAccessibleIds }`; results gain `score`. `BackendSearchProvider` is now `SearchProviderDefinition`. Titles, subtitles, categories and the provider `name` are `Text`; `COMMAND_CATEGORY` is a `Text` message ref exported from `@checkstack/command-common`. Result `requiredAccessRules` are `AccessRule` objects and are served unchanged (no plugin prefix is added), so a plugin may require another plugin's rule. A dotted result id must start with the contributing plugin id (or a declared `aliasNamespaces` entry). The provider registry is instance-owned instead of module-global.
  - Usage reporting: every metric declares `label` and `description` (`Text`), optional `unit` and `level` (`size` defaults to `basic`; gauges and counters are `usage`), and gauges/counters accept a `labels` allow-list (list or pattern). `size` uses `name` instead of `key`. `collect` takes `{ signal }`. `getStatus` returns `contributedMetrics`, shown under the report preview.
  - Tips: `TourContribution` is branded and can only be built with `defineTourContribution`. `defineTourChapter` accepts `after` / `before` anchors; ordering is done by `orderChapters` on the backend and in the browser.
  - Dashboards: `dashboardBlockExtensionPoint.register` takes an explicit `kind: "dataSource" | "widget"` (no property sniffing) and an optional `aliasNamespaces`. `defineDashboardWidgetSpec` qualifies widget ids; ids are verified against the registering plugin. Stored panel queries and visualization options are versioned: `queryVersion` / `queryMigrations` on `defineDashboardDataSourceSpec`, `optionsVersion` / `optionsMigrations` on visualization specs; the version lives in a reserved `$v` key and an unstamped stored document is version 1 (no data migration needed, existing dashboards keep working). The starter templates no longer name `healthcheck.*` / `slo.*` data sources: plugins contribute template panels through `DashboardTemplatePanelsSlot`; the AI building-blocks example panel is built from the first registered time-series data source.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/auth-common@1.0.0
  - @checkstack/secrets-common@1.0.0
  - @checkstack/secrets-backend@1.0.0
  - @checkstack/gitops-common@1.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/ai-backend-api@1.0.0
  - @checkstack/notification-backend-api@1.0.0
  - @checkstack/problems-common@1.0.0
  - @checkstack/command-backend-api@1.0.0
  - @checkstack/gitops-backend-api@1.0.0
  - @checkstack/problems-backend-api@1.0.0
  - @checkstack/secrets-backend-api@1.0.0
  - @checkstack/tips-backend-api@1.0.0
  - @checkstack/queue-api@1.0.0

## 0.5.36

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0
  - @checkstack/command-backend@0.3.8
  - @checkstack/secrets-backend@0.3.18

## 0.5.35

### Patch Changes

- @checkstack/backend-api@0.37.1
- @checkstack/command-backend@0.3.7
- @checkstack/secrets-backend@0.3.17

## 0.5.34

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [4a4dce4]
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/gitops-common@0.8.0
  - @checkstack/command-backend@0.3.6
  - @checkstack/queue-api@0.4.3
  - @checkstack/secrets-backend@0.3.16

## 0.5.33

### Patch Changes

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/command-backend@0.3.5
  - @checkstack/common@0.24.1
  - @checkstack/secrets-backend@0.3.15
  - @checkstack/gitops-common@0.7.6
  - @checkstack/queue-api@0.4.2

## 0.5.32

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/secrets-backend@0.3.14
  - @checkstack/command-backend@0.3.4

## 0.5.31

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3
  - @checkstack/secrets-backend@0.3.13
  - @checkstack/command-backend@0.3.3

## 0.5.30

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2
  - @checkstack/secrets-backend@0.3.12
  - @checkstack/command-backend@0.3.2

## 0.5.29

### Patch Changes

- @checkstack/backend-api@0.35.1
- @checkstack/command-backend@0.3.1
- @checkstack/secrets-backend@0.3.11

## 0.5.28

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/command-backend@0.3.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/secrets-backend@0.3.10
  - @checkstack/gitops-common@0.7.5
  - @checkstack/queue-api@0.4.1

## 0.5.27

### Patch Changes

- @checkstack/secrets-backend@0.3.9
- @checkstack/backend-api@0.34.1
- @checkstack/command-backend@0.2.27

## 0.5.26

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/backend-api@0.34.0
  - @checkstack/queue-api@0.4.0
  - @checkstack/common@0.23.0
  - @checkstack/command-backend@0.2.26
  - @checkstack/secrets-backend@0.3.8
  - @checkstack/gitops-common@0.7.4

## 0.5.25

### Patch Changes

- Updated dependencies [d00e099]
  - @checkstack/backend-api@0.33.0
  - @checkstack/command-backend@0.2.25
  - @checkstack/common@0.22.0
  - @checkstack/gitops-common@0.7.3
  - @checkstack/queue-api@0.3.19
  - @checkstack/secrets-backend@0.3.7

## 0.5.24

### Patch Changes

- @checkstack/backend-api@0.32.1
- @checkstack/command-backend@0.2.24
- @checkstack/secrets-backend@0.3.6

## 0.5.23

### Patch Changes

- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/command-backend@0.2.23
  - @checkstack/secrets-backend@0.3.5

## 0.5.22

### Patch Changes

- 43e4484: Batch hot-path scoped-db reads/writes into single transactions to cut per-query round-trips.

  The scoped-db proxy wraps every standalone query in its own `BEGIN → SET LOCAL search_path → query → COMMIT`, so a path issuing N sequential queries paid N round-trips and checked out a connection N times. These reads/writes now run under one `withScopedTransaction`, collapsing the batch to a single `SET LOCAL` on one connection. Behavior is unchanged:

  - healthcheck: `getSystemHealthOverview`'s `1 + N·(2+E)` read fan-out.
  - incident/maintenance: `getIncident`/`getMaintenance` (4 reads), `getManyEntityStates`, `listOpenIncidentsBySystem` / `getActiveMaintenancesBySystem`, `getMaintenanceWindowsForRange`; the `list*` / `*ForSystem` per-row `N+1` system lookups collapsed to a single set-based `inArray` read; maintenance `transitionStatus` update+insert made atomic; `addUpdate`/`editUpdate`/`addLink` use `.returning()` instead of a follow-up re-select.
  - ai: `appendMessage`, memory `saveOrUpdate`.
  - notification: `resolveInheritedGroups`.
  - status-page: subscriber `verify` (4 reads) and `unsubscribe` (3 reads).
  - announcement: `getActiveAnnouncements` / `dismissAnnouncement` / `createAnnouncement`.
  - gitops: `upsertProvenance`.

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/backend-api@0.31.1
  - @checkstack/secrets-backend@0.3.4
  - @checkstack/command-backend@0.2.22

## 0.5.21

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/backend-api@0.31.0
  - @checkstack/command-backend@0.2.21
  - @checkstack/gitops-common@0.7.3
  - @checkstack/queue-api@0.3.19
  - @checkstack/secrets-backend@0.3.3

## 0.5.20

### Patch Changes

- Updated dependencies [390d9cf]
  - @checkstack/backend-api@0.30.0
  - @checkstack/command-backend@0.2.20
  - @checkstack/secrets-backend@0.3.2

## 0.5.19

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1
  - @checkstack/command-backend@0.2.19
  - @checkstack/gitops-common@0.7.2
  - @checkstack/queue-api@0.3.18
  - @checkstack/secrets-backend@0.3.1

## 0.5.18

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/secrets-backend@0.3.0
  - @checkstack/common@0.20.0
  - @checkstack/command-backend@0.2.18
  - @checkstack/gitops-common@0.7.1
  - @checkstack/queue-api@0.3.17

## 0.5.17

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0
  - @checkstack/command-backend@0.2.17
  - @checkstack/secrets-backend@0.2.17

## 0.5.16

### Patch Changes

- Updated dependencies [0cac684]
  - @checkstack/gitops-common@0.7.0
  - @checkstack/backend-api@0.27.1
  - @checkstack/command-backend@0.2.16
  - @checkstack/secrets-backend@0.2.16

## 0.5.15

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/command-backend@0.2.15
  - @checkstack/gitops-common@0.6.8
  - @checkstack/queue-api@0.3.16
  - @checkstack/secrets-backend@0.2.15

## 0.5.14

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/backend-api@0.26.1
  - @checkstack/command-backend@0.2.14
  - @checkstack/gitops-common@0.6.7
  - @checkstack/queue-api@0.3.15
  - @checkstack/secrets-backend@0.2.14

## 0.5.13

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/gitops-common@0.6.6
  - @checkstack/command-backend@0.2.13
  - @checkstack/common@0.17.0
  - @checkstack/queue-api@0.3.14
  - @checkstack/secrets-backend@0.2.13

## 0.5.12

### Patch Changes

- 8cad340: Widen Cmd+K command-palette coverage to every top-level sidebar destination.

  The command palette previously only surfaced commands from a handful of plugins,
  so large feature areas were silently unreachable from search. Each of these
  plugins now registers a "navigate to <feature>" command per top-level route via
  `registerSearchProvider`, so every sidebar destination they own is reachable
  from Cmd+K (entity search can come later):

  - dependency: "Dependency Map"
  - status-page: "Status pages"
  - satellite: "Satellites"
  - gitops: "GitOps", "Kind Registry"
  - secrets: "Secrets"
  - notification: "Notification Settings"
  - script-packages: "Script Packages", "Script Sandbox"

  Each command reuses the plugin's own route helper (`resolveRoute`) for its href
  and carries the same access rule that gates its sidebar nav entry, so palette
  visibility matches sidebar visibility. The notification command carries no
  access rule, matching its authenticated-only nav entry.

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/secrets-backend@0.2.12
  - @checkstack/backend-api@0.25.0
  - @checkstack/common@0.17.0
  - @checkstack/command-backend@0.2.12
  - @checkstack/gitops-common@0.6.5
  - @checkstack/queue-api@0.3.14

## 0.5.11

### Patch Changes

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1
  - @checkstack/secrets-backend@0.2.11
  - @checkstack/command-backend@0.2.11

## 0.5.10

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/command-backend@0.2.10
  - @checkstack/secrets-backend@0.2.10

## 0.5.9

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/secrets-backend@0.2.9
  - @checkstack/command-backend@0.2.9
  - @checkstack/gitops-common@0.6.4
  - @checkstack/queue-api@0.3.13

## 0.5.8

### Patch Changes

- Updated dependencies [6005271]
  - @checkstack/backend-api@0.22.0
  - @checkstack/command-backend@0.2.8
  - @checkstack/secrets-backend@0.2.8

## 0.5.7

### Patch Changes

- @checkstack/secrets-backend@0.2.7
- @checkstack/backend-api@0.21.7
- @checkstack/command-backend@0.2.7

## 0.5.6

### Patch Changes

- @checkstack/backend-api@0.21.6
- @checkstack/command-backend@0.2.6
- @checkstack/secrets-backend@0.2.6

## 0.5.5

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/common@0.15.0
  - @checkstack/gitops-common@0.6.3
  - @checkstack/secrets-backend@0.2.5
  - @checkstack/command-backend@0.2.5
  - @checkstack/queue-api@0.3.12

## 0.5.4

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/command-backend@0.2.4
  - @checkstack/secrets-backend@0.2.4

## 0.5.3

### Patch Changes

- @checkstack/backend-api@0.21.3
- @checkstack/command-backend@0.2.3
- @checkstack/common@0.14.1
- @checkstack/gitops-common@0.6.2
- @checkstack/queue-api@0.3.11
- @checkstack/secrets-backend@0.2.3

## 0.5.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/backend-api@0.21.2
  - @checkstack/command-backend@0.2.2
  - @checkstack/gitops-common@0.6.2
  - @checkstack/queue-api@0.3.11
  - @checkstack/secrets-backend@0.2.2

## 0.5.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/queue-api@0.3.10
  - @checkstack/command-backend@0.2.1
  - @checkstack/gitops-common@0.6.1
  - @checkstack/secrets-backend@0.2.1

## 0.5.0

### Minor Changes

- 9dcc848: Align workspace dependency versions and migrate React Router to v7.

  BREAKING CHANGES (React Router v7): All frontend packages now depend on `react-router-dom@^7.16.0`. Previously the workspace declared four divergent ranges (`^6.20.0`, `^6.22.0`, `^7.1.1`, `^7.14.2`), which resolved both `react-router@6` and `react-router@7` into a single bundle. Everything is now unified on v7. The public imports the app uses (`BrowserRouter`, `Routes`, `Route`, `Link`, `NavLink`, `MemoryRouter`, `useNavigate`, `useParams`, `useSearchParams`, `useLocation`) are unchanged between v6 and v7, so no source rewrites were required - but any out-of-tree plugin still on react-router v6 should upgrade to v7 (see the React Router v6 -> v7 upgrade guide) to share the host's single router instance via the import map.

  Other unified ranges (no API change): `react` -> `^18.3.1`, the `@orpc/*` family (`contract`, `server`, `client`, `tanstack-query`, `openapi`, `zod`) -> `^1.14.4`, and `better-auth` -> `^1.6.13`.

  Removed the pre-rename `@orpc/react-query` leftover from `@checkstack/frontend-api`; its `createRouterUtils` / `RouterUtils` / `ProcedureUtils` now come from `@orpc/tanstack-query` (the package already in use).

  Stale in-range runtime deps pulled up to current published versions: `hono` `^4.12.23`, `@tanstack/react-query` (+devtools) `^5.100.14`, `date-fns` `^4.4.0`, `jose` `^6.2.3`, `tar` `^7.5.16`, `semver` `^7.8.1`, `@xyflow/react` `^12.11.0`.

### Patch Changes

- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/backend-api@0.21.0
  - @checkstack/common@0.13.0
  - @checkstack/command-backend@0.2.0
  - @checkstack/gitops-common@0.6.0
  - @checkstack/secrets-backend@0.2.0
  - @checkstack/queue-api@0.3.9

## 0.4.1

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0
  - @checkstack/secrets-backend@0.1.1
  - @checkstack/command-backend@0.1.33
  - @checkstack/queue-api@0.3.8

## 0.4.0

### Minor Changes

- b995afb: Surface per-variant config documentation for the `Automation` GitOps kind.

  The GitOps editor and Kind Registry Browser now show the right config schema
  for each automation trigger and provider action when authoring an
  `Automation` YAML, mirroring how the `Healthcheck` kind documents its
  strategy/collector configs:

  - `triggers[].config` — one entry per registered trigger that declares a
    `configSchema`, conditioned on the chosen `triggers[].event`.
  - `actions[].config` — one entry per registered provider action,
    conditioned on the chosen `actions[].action`.

  New plugin-author contract on the entity kind registry:

  - `@checkstack/gitops-common` / `@checkstack/gitops-backend`: add
    `EntityKindRegistry.registerSpecSchemaDocumentationProvider(provider)`. The
    provider is a thunk invoked on every `describeKinds()` (i.e. each time the
    kind-browser RPC is queried), so the docs it returns reflect the current
    state of whatever it reads — order-independent.

  Why a lazy provider (and not the existing eager
  `registerSpecSchemaDocumentation`): unlike Healthcheck, whose
  strategy/collector registries are core services fully populated before any
  plugin's `afterPluginsReady`, the automation trigger/action registries are
  filled by other plugins across their `init` / `afterPluginsReady` phases with
  no guaranteed ordering. Several plugins (catalog/maintenance/notification)
  register their provider actions in their own `afterPluginsReady`, so the
  previous one-shot eager registration snapshotted a half-populated (often
  empty) registry and the Automation kind's "Additional Schemas" came up empty.
  automation-backend now registers a provider instead, so trigger/action config
  docs always reflect the fully-populated registries.

  Documentation-only surface; no runtime reconcile behaviour changes.

- 270ef29: Add the Secrets platform (Phase 1): a central, plugin-agnostic secret manager with a pluggable backend extension point, a cross-plugin resolver service, and a universal Jenkins-style masking layer.

  - New packages: `secrets-common` (schemas, contract, `secrets.read`/`secrets.manage`, masking utils), `secrets-backend` (`SecretBackend` extension point, `secretResolverRef`/`secretAdminRef` services, run-scoped masking context, RPC router), `secrets-backend-local` (default AES-256-GCM backend, owns the `secrets` table promoted from gitops), `secrets-frontend` (admin Settings page).
  - Resolution machinery (`resolveSecretsBySchema`, `SecretStore`, `${{ secrets.NAME }}` / `x-secret`) is promoted out of `gitops-backend` into `secrets-backend`. GitOps now resolves and manages secrets through the platform's service refs (single source of truth); its secret table is migrated without loss.
  - Universal masking seam wired at the central script-output boundaries: automation `run_script` / `run_shell` artifacts and the in-UI test panel redact run-scoped secret values from `result`/`stdout`/`stderr`/`error` before persist/return. Phase 1 resolves no run-scoped secrets yet, so masking is a no-op until Phase 2; the seam guarantees the boundary exists.
  - No endpoint returns a secret value to a browser: DTOs expose only name/metadata/`hasValue`.

  BREAKING CHANGES: `gitops-backend` now depends on `secrets-backend` and resolves/manages secrets through it. The `secrets` table is owned by `secrets-backend-local`; the gitops `secrets` table is retained as a migration source but is no longer the source of truth.

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
  - @checkstack/backend-api@0.19.0
  - @checkstack/gitops-common@0.5.0
  - @checkstack/secrets-backend@0.1.0
  - @checkstack/command-backend@0.1.32
  - @checkstack/queue-api@0.3.7

## 0.3.7

### Patch Changes

- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/command-backend@0.1.31
  - @checkstack/gitops-common@0.4.2
  - @checkstack/queue-api@0.3.6

## 0.3.6

### Patch Changes

- @checkstack/backend-api@0.17.1
- @checkstack/command-backend@0.1.30
- @checkstack/queue-api@0.3.5

## 0.3.5

### Patch Changes

- f23f3c9: Add `correlationMiddleware` to `@checkstack/backend-api` and apply it
  to every plugin/core router so each request carries a stable
  `x-correlation-id` (read from the inbound header, or freshly minted
  via `crypto.randomUUID()` when absent) and an auto-injected child
  logger bound with `{ correlationId, pluginId, userId? }`. The ID is
  echoed back on the response header so the caller can correlate their
  client-side trace to the server logs.

  The `Logger` interface in `@checkstack/backend-api` now formally
  documents the structured-metadata convention (`logger.info("msg",
{ ...meta })`) alongside the long-standing varargs shape. Winston's
  splat handling already routes both shapes through the same vararg
  slot, so existing call sites are unaffected. A new optional
  `Logger.child(meta)` method captures the metadata-binding contract the
  new middleware relies on; production loggers always implement it,
  minimal test mocks may omit it (the middleware falls back gracefully).

  `RpcContext` grew two optional `Headers` bags, `requestHeaders` and
  `responseHeaders`, populated by the outer Hono `/api/*` and `/rest/*`
  handlers in `@checkstack/backend`. They are write-through observation
  points for middleware; an `RpcContext` constructed without them (S2S
  clients, tests) keeps working — the echo is a silent no-op and the ID
  is still bound onto the child logger for server-side correlation.

  The scaffolding template in `@checkstack/scripts` was updated so any
  new plugin generated via `bun run create` wires the middleware in the
  expected `.use(correlationMiddleware).use(autoAuthMiddleware)` order
  out of the box.

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/command-backend@0.1.29
  - @checkstack/gitops-common@0.4.1
  - @checkstack/queue-api@0.3.4

## 0.3.4

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/command-backend@0.1.28
  - @checkstack/queue-api@0.3.3

## 0.3.3

### Patch Changes

- b33fb4d: Refresh `bun.lock` to clear MEDIUM-severity Trivy advisories on transitive
  runtime dependencies. No public API change — bumping every workspace
  package that lists `@orpc/server` as a direct dep so consumers re-resolve
  the optional `ws` peer to the patched release on their next install.

  - `ws` `8.20.0` → `8.20.1` (CVE-2026-45736). Pulled into the install tree
    as `@orpc/server`'s optional WebSocket peer; Bun auto-installs it into
    every backend package that depends on `@orpc/server`, so a stale 8.20.0
    ships in the consumer's `node_modules` until the parent package
    re-resolves.
  - `brace-expansion` `5.0.5` → `5.0.6` (CVE-2026-45149). Pulled in only
    through dev tooling (`minimatch@10` via `@typescript-eslint` and
    `storybook`'s `glob@13`), so it does not ship to consumers and no
    workspace `package.json` lists it; the lockfile bump alone clears the
    finding for the Docker image and the local dev tree. No version bump
    is attributed to this advisory.

  The fix lives entirely in `bun.lock` — no `package.json`, `overrides`, or
  `resolutions` change is needed because both parent ranges (`minimatch@10
→ brace-expansion@^5.0.5`, `@orpc/server / storybook / happy-dom →
ws@>=8.18.x`) already accept the patched releases, and `bun install`
  keeps the resolved versions sticky after the initial `bun update`.

- Updated dependencies [1909a61]
- Updated dependencies [b33fb4d]
  - @checkstack/backend-api@0.15.3
  - @checkstack/command-backend@0.1.27
  - @checkstack/queue-api@0.3.2

## 0.3.2

### Patch Changes

- b627562: Bump direct and transitive dependencies to clear MEDIUM-severity advisories
  that Trivy now surfaces alongside CRITICAL/HIGH.

  Direct version bumps in package.json:

  - `@checkstack/catalog-backend`, `@checkstack/gitops-backend`,
    `@checkstack/healthcheck-frontend`: `uuid` `^13.0.0` → `^14.0.0`
    (GHSA-w5hq-g745-h8pq, missing buffer bounds check in v3/v5/v6). Also
    dropped the now-redundant `@types/uuid` devDependency — uuid 14 ships
    its own types and the npm `@types/uuid` package is a stub.
  - `@checkstack/gitops-backend`: `yaml` `^2.7.0` → `^2.8.3`
    (GHSA-48c2-rrv3-qjmp, stack overflow on deeply nested collections).
  - `@checkstack/dev-server`: `vite` `^5.4.0` → `^8.0.12`
    (GHSA-4w7w-66w2-5vf9, path traversal in optimized-deps `.map` handling)
    and `@vitejs/plugin-react` `^4.3.4` → `^6.0.1` to stay inside the new
    vite peer range.

  Root `overrides` / `resolutions` to bypass transitive pins that block the
  walk:

  - `dompurify` `^3.4.3` — `monaco-editor@0.55.1` pins `dompurify@3.2.7`
    exactly, so the only way to pick up the eight DOMPurify XSS / prototype
    pollution advisories (GHSA-v2wj-7wpq-c8vv et al.) is an override.
    Affects `@checkstack/ui`, which is the only consumer of monaco.
  - `uuid` `^14.0.0` — also forces `bullmq`'s nested `uuid@11.1.0`
    (vulnerable per GHSA-w5hq-g745-h8pq) to the patched line. Affects
    `@checkstack/queue-bullmq-backend`.
  - `yaml` `^2.9.0` — covers transitive resolutions that would otherwise
    pin pre-2.8.3 yaml.

  The CI image scan (`.github/workflows/pr-checks.yml`) and the local
  `bun run audit:*` helper now include `MEDIUM` alongside `CRITICAL,HIGH`,
  so future MEDIUM regressions fail the pipeline. The production Dockerfile
  also strips vendored `test/`, `tests/`, `__tests__/`, `benchmark/`,
  `benchmarks/`, `example/` and `examples/` folders from `node_modules`
  before the runtime stage — those tarball artefacts ship their own
  nested `package.json` (`benchmark`, `tedious-benchmarks`, etc.) which
  Trivy was scanning as if they were real packages.

## 0.3.1

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/gitops-common@0.4.0
  - @checkstack/backend-api@0.15.2
  - @checkstack/command-backend@0.1.26
  - @checkstack/queue-api@0.3.1

## 0.3.0

### Minor Changes

- f6f9a5c: Surface the source repository for GitOps-managed entities and gate the
  system→group remove button on the system's lock state.

  - `provenanceSchema` now carries a `sourceUrl` field, derived on the
    backend from the provider type, baseUrl, repository and filePath. URLs
    are constructed for github.com / gitlab.com and self-hosted
    GitHub/GitLab where the API base ends in `/api/v3` or `/api/v4`. Other
    baseUrls fall back to `null` so the UI keeps showing the raw path.
  - New `useProvenanceLocks` hook (bulk variant of `useProvenanceLock`)
    for views that render many entities and need to look up locks
    client-side.
  - New `<GitOpsSourceBadge>` popover component that replaces the bare
    GitBranch icon on system and group catalog cards. The popover
    surfaces the repository, file path, and a "View in source provider"
    deep link.
  - `<GitOpsLockBanner>` repo line is now a real link when a sourceUrl is
    available.
  - The system→group remove button in the catalog now disables itself
    when the system is GitOps-managed, matching the backend lock that was
    already in place.

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [f6f9a5c]
- Updated dependencies [aa89bc5]
  - @checkstack/common@0.9.0
  - @checkstack/gitops-common@0.3.0
  - @checkstack/queue-api@0.3.0
  - @checkstack/backend-api@0.15.1
  - @checkstack/command-backend@0.1.25

## 0.2.8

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

- Updated dependencies [50e5f5f]
  - @checkstack/backend-api@0.15.0
  - @checkstack/common@0.8.0
  - @checkstack/gitops-common@0.2.2
  - @checkstack/queue-api@0.2.18
  - @checkstack/command-backend@0.1.24

## 0.2.7

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/command-backend@0.1.23
  - @checkstack/queue-api@0.2.17
  - @checkstack/common@0.7.0
  - @checkstack/gitops-common@0.2.1

## 0.2.6

### Patch Changes

- 32d52c6: chore: add `drizzle-kit` as a dev dependency

  Lets each backend package run `drizzle-kit generate` locally without
  relying on the workspace-level binary. No runtime impact — devDeps
  only.

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/backend-api@0.14.0
  - @checkstack/command-backend@0.1.22
  - @checkstack/queue-api@0.2.16

## 0.2.5

### Patch Changes

- @checkstack/backend-api@0.13.1
- @checkstack/command-backend@0.1.21
- @checkstack/queue-api@0.2.15

## 0.2.4

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/backend-api@0.13.0
  - @checkstack/command-backend@0.1.20
  - @checkstack/gitops-common@0.2.1
  - @checkstack/queue-api@0.2.14

## 0.2.3

### Patch Changes

- adc89a8: Fix GitOps engine skipping retry of failed entities

  - Updated the fast-path condition in the Reconciler engine to only skip reconciliation if the entity is in a `synced` state.
  - Prevents entities from remaining permanently stuck in an error state without being retried if the underlying YAML file is not modified.

## 0.2.2

### Patch Changes

- b53a40e: Fix GitOps entity update failures due to pending error records

  - Ensured the `existingEntityId` parameter in the Reconciler engine is set to `undefined` instead of a `"pending-UUID"` when handling entities that failed to sync initially.
  - Hardened the `Healthcheck` GitOps kind logic to explicitly ignore `"pending-"` IDs, preventing SQL update errors on synthetic provenance IDs.
  - Fixed a bug where resolving YAML syntax errors would cause the subsequent sync to fail with `failed query: update [...]` because it attempted to update the nonexistent `"pending-"` entity instead of creating a new one.

## 0.2.1

### Patch Changes

- 57d54de: Fix GitOps Healthcheck reconciliation engine and Kind Registry UI

  - Mandated fully qualified IDs for all healthcheck strategies and collector definitions.
  - Refactored the Kind Registry UI to display schema documentation in beautifully formatted, interactive YAML examples.
  - Entity Envelope Fields and Base Spec Schema are now displayed in collapsed accordions.
  - Fixed condition logic that broke the collector documentation display.
  - Enhanced UX by dynamically injecting fully-qualified strategy variants directly into the YAML examples.

## 0.2.0

### Minor Changes

- 8ef367a: Added `registerSpecSchemaDocumentation` to EntityKindRegistry to allow plugins to provide detailed JSON Schemas for specific configurations. The frontend now displays these registered schemas as dropdown alternatives, improving the developer experience when authoring GitOps configurations.
- cb65e9d: ### Schema-driven secret resolution, rotation invalidation, and security hardening

  **Breaking**: Replaced `{ secretRef: "..." }` object syntax with `${{ secrets.NAME }}` template interpolation. The `secretField()`, `secretRefSchema`, `isSecretRef`, `SecretRef`, and `ResolvedSecretField` exports have been removed from `@checkstack/gitops-common`.

  **Breaking**: `ReconcileContext.resolveSecretsBySchema()` now returns `{ resolved: T; warnings: string[] }` instead of `T` directly. Plugins must destructure the result. Warnings contain messages for `${{ secrets.NAME }}` templates found in non-secret fields (fields without `x-secret` annotation).

  **New features**:

  - Secrets can be referenced in **any string field** using `${{ secrets.NAME }}` syntax
  - Inline interpolation is supported: `"postgres://user:${{ secrets.DB_PASS }}@host/db"`
  - Resolution is **schema-driven** — reuses the existing `configString({ "x-secret": true })` pattern from DynamicForm
  - Secret rotation now automatically invalidates affected entities, triggering re-reconciliation on the next sync cycle
  - New `getSecretUsage` RPC endpoint to look up which entities reference a given secret
  - Secrets UI now shows an expandable usage panel per secret showing referencing entities
  - Reconciliation warnings: templates in non-secret fields are detected and surfaced in the provenance UI
  - New `secretNameSchema` and `SECRET_NAME_REGEX` exports for validating secret names

  **Security**:

  - Secret names are validated at creation: must start with a letter, contain only `[a-zA-Z0-9_-]`, max 63 chars
  - Secrets are validated to exist at sync time but **not pre-resolved** into the spec
  - Templates in `metadata` fields are **rejected** to prevent secret leaks via display fields
  - Only fields with `x-secret` schema annotations get resolved — no escape hatch
  - Templates in non-secret fields emit warnings (stored in provenance, visible in UI) instead of silently passing

  **Migration**: Update YAML descriptors to use `${{ secrets.NAME }}` instead of `secretRef: name`. Remove `secretField()` imports from plugin schemas — use `configString({ "x-secret": true })` to annotate secret fields. Destructure `const { resolved } = await context.resolveSecretsBySchema({ value, schema })` (return type changed from `T` to `{ resolved: T; warnings: string[] }`).

### Patch Changes

- Updated dependencies [8ef367a]
- Updated dependencies [cb65e9d]
  - @checkstack/gitops-common@0.2.0

## 0.1.2

### Patch Changes

- 79cf5f8: ### GitOps: Fix sync lifecycle management

  - Schedule recurring sync job immediately when creating a provider (previously required server restart)
  - Reschedule recurring job when provider's sync interval is updated
  - Cancel recurring job when provider is deleted
  - Fix manual sync trigger being silently dropped due to job ID deduplication

## 0.1.1

### Patch Changes

- 86bab6a: ### GitOps: Fix authentication token handling

  - Made `authToken` optional in `ReconcileProviderParams` and `ScraperOptions` to support unauthenticated access to public repositories
  - GitHub and GitLab scrapers now conditionally set authentication headers only when a token is provided
  - Sync worker now decrypts the encrypted `authToken` from the database before passing it to scrapers, fixing authentication failures caused by sending encrypted values in HTTP headers

  ### SLO: Fix premature Nines Club achievement unlock

  - The "Nines Club" achievement now requires both ≥99.99% availability **and** a 365-day compliance streak, preventing immediate unlock on newly created SLOs with 100% default availability

  ### SLO: Align frontend achievement descriptions with backend criteria

  - Fixed mismatched descriptions for Iron Uptime (7-day, not 30), Diamond Uptime (30-day, not 90), Clean Sheet (rolling window, not quarter), Full Coverage (3+ SLOs, not all systems in group), and Nines Club (99.99%)

  ### SLO: Enrich milestones with system names

  - The `getRecentMilestones` endpoint now resolves human-readable system names via the Catalog API instead of returning raw system IDs

- Updated dependencies [86bab6a]
  - @checkstack/gitops-common@0.1.1

## 0.1.0

### Minor Changes

- 6c40b5b: feat: add GitOps Entity System foundation — entity envelope schema, Entity Kind Registry extension point, secret field utility, secret resolution engine, provenance tracking, and RPC contract
- 6c40b5b: Generalized provenance system and GitOps frontend plugin

  **Breaking**: `EntityKindDefinition.reconcile()` now returns `{ entityId: string }` instead of `void`. Plugins must return the plugin-specific entity ID (e.g., catalog system UUID) so the engine can store it in provenance.

  - Added `entityId` column to the provenance table (non-nullable)
  - Reconciler engine passes `existingEntityId` to plugins for updates
  - `getProvenance` now supports lookup by `entityId` in addition to `entityName`
  - Added provider CRUD endpoints: `createProvider`, `updateProvider`, `deleteProvider`
  - Created `gitops-frontend` plugin with provider management, secret management, and sync status dashboard
  - Removed `gitops_entity_name` metadata markers from catalog entities
  - Removed `findSystemByGitOpsName`, `deleteSystemByGitOpsName` (and Group equivalents) from EntityService
  - Added provenance-based UI locking in catalog-frontend: edit/delete/drag disabled for GitOps-managed systems and groups

- 6c40b5b: ### GitOps Ecosystem: Healthcheck Kind Registration (Phase 5)

  **gitops-common**: Added required `resolveEntityRef` to `ReconcileContext`, enabling extension reconcilers to resolve cross-kind entity references (e.g., healthcheck refs in System extensions).

  **gitops-backend**: Updated reconciler to populate `resolveEntityRef` by querying local provenance — no RPC round-trip needed.

  **healthcheck-backend**: Registered `kind: Healthcheck` and `System → healthchecks` extension with the EntityKindRegistry:

  - Validates strategy configs against registered strategy schemas at reconcile time
  - Validates collector configs against registered collector schemas at reconcile time
  - Manages system ↔ healthcheck associations with automatic stale removal

  **healthcheck-frontend**: Added GitOps provenance locking to the HealthCheck IDE editor — GitOps-managed health checks show a lock banner and disable editing.

  **catalog-backend**: Updated test fixtures for new required `resolveEntityRef` context field.

- 6c40b5b: Add GitOps discovery and sync engine (Phase 2)

  - YAML document parser with multi-document support and SHA-256 content hashing for diff detection
  - GitHub scraper: org/user repo enumeration, single-repo mode, default branch resolution, recursive Git Trees API, minimatch path filtering, Link header pagination
  - GitLab scraper: group project enumeration (including subgroups), single-project mode, recursive tree walking, minimatch filtering, x-next-page pagination
  - Configurable `baseUrl` per provider for GitHub Enterprise and self-managed GitLab instances
  - Reconciliation orchestrator: scrape → parse → validate → resolve secrets → reconcile (base + extensions) → provenance tracking → orphan detection
  - Sync worker: recurring queue jobs per provider, one-off manual trigger via triggerSync RPC
  - Per-entity error isolation ensures individual failures don't halt the sync

- 6c40b5b: Add Kind Registry browser and developer documentation

  - Added `gitopsAccess.kinds.read` access rule for standalone Kind Registry access
  - Added `describeKinds()` method to the internal entity kind registry, serializing Zod schemas to JSON Schema
  - Added `listKinds` RPC endpoint gated by the new access rule
  - Created standalone Kind Registry page with schema visualization, extension listing, and auto-generated YAML examples
  - Added Kind Registry link to the user menu
  - Created developer documentation for entity kind and extension registration in `docs/backend/gitops-entity-kinds.md`

### Patch Changes

- 6c40b5b: Register catalog System and Group as GitOps entity kinds

  - **catalog-backend**: Registers `kind: System` and `kind: Group` with the GitOps Entity Kind Registry. The catalog now supports declarative management via YAML descriptors in Git repositories. Systems and groups are reconciled using the `metadata.gitops_entity_name` marker for cross-sync identity lookup.
  - **gitops-backend**: Wires up the delete reconciler for orphan cleanup — both automatic deletion (via `deletionPolicy: "auto"`) and manual orphan confirmation now invoke the owning plugin's `delete()` handler before removing provenance entries.

- Updated dependencies [6c40b5b]
- Updated dependencies [6c40b5b]
- Updated dependencies [6c40b5b]
- Updated dependencies [6c40b5b]
  - @checkstack/gitops-common@0.1.0
