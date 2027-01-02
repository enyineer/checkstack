# @checkstack/cache-memory-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/cache-api@1.0.1
  - @checkstack/cache-memory-common@1.0.1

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

- fe5dedc: 1.0 API sweep for the provider and strategy plugins (auth, integration, notification, queue, cache): every config schema now has bounded strings, arrays and numbers (`.max`, `.int()`, port and timeout ranges), so API callers, GitOps and AI agents get a validated, documented contract. Secret fields keep working (the registry metadata survives the bounds). Limits are deliberately loose so real stored configs stay valid.

  The limits below are enforced when a config is saved or submitted. A config stored by 0.x that is outside them keeps loading (with one warning naming the fields) until it is saved again.

  BREAKING CHANGES:

  - `@checkstack/auth-ldap-backend`: `url` max 2048; `bindDN`, `baseDN`, `searchFilter` max 1024; `bindPassword` max 4096; attribute names (`usernameAttribute`, `attributeMapping.*`, `groupMapping.memberOfAttribute`) max 128; `groupMapping.mappings` max 500 entries with non-empty `directoryGroup` (max 1024) and `checkstackRole` (max 128); `tlsOptions.ca` max 65536; `timeout` must be an integer from 100 to 120000 ms.
  - `@checkstack/auth-saml-backend`: `idpMetadataUrl` and `idpSingleSignOnUrl` max 2048; `idpMetadata` max 1048576; `idpEntityId` max 1024; `spEntityId` now non-empty (max 1024); certificate and key fields max 65536; attribute mappings and `groupMapping.groupAttribute` max 512; `groupMapping.mappings` max 500 entries with non-empty group and role.
  - `@checkstack/auth-github-backend`: `clientId` max 512, `clientSecret` max 1024.
  - `@checkstack/integration-jira-backend`: connection `baseUrl` max 2048, `email` max 320, `apiToken` max 4096; action configs bounded (`summary` max 255, `description` and comment bodies max 32767, `jql` max 8192, `fieldMappings` max 100, connection/project/issue-type ids non-empty).
  - `@checkstack/integration-teams-backend` and `@checkstack/notification-teams-backend`: `tenantId` must be non-empty, max 255 and match `[A-Za-z0-9._-]+` (a tenant GUID or domain; it is interpolated into the token URL), `clientId` non-empty max 255, `clientSecret` max 4096. Post-message action: `teamId`/`channelId` max 512, `title` max 512, `body` max 28000.
  - `@checkstack/integration-webex-backend`: connection `botToken` max 4096; post-message `markdown` max 7439 (Webex message limit), `roomId` max 512.
  - `@checkstack/notification-webex-backend`: `botToken` max 4096; `personId` max 512.
  - `@checkstack/integration-webhook-backend`: `url` max 2048; `customHeaders` max 100 entries (name max 256, value max 8192); `body` max 10 MiB; `retryOnStatus` max 20 entries, each an integer 100-599; auth fields bounded.
  - `@checkstack/integration-script-backend`: shell and script `script` max 1000000 characters; shell `env` max 200 variables (key max 128, value max 65536); `workingDirectory` max 4096.
  - `@checkstack/notification-smtp-backend`: `port` must be an integer 1-65535; `host` max 253; `username` max 512; `password` max 4096; `fromAddress` max 320; `fromName` max 256; layout `logoUrl` max 2048, colors max 64, `footerText` max 1000.
  - `@checkstack/notification-webhook-backend`: `timeoutSeconds` must be an integer; user `url` max 2048; `signingSecret` max 1024.
  - `@checkstack/notification-slack-backend`, `@checkstack/notification-discord-backend`, `@checkstack/notification-gotify-backend`, `@checkstack/notification-backstage-backend`: URLs max 2048, tokens max 512 (Gotify) or 4096 (Backstage), Backstage `defaultEntityPrefix` max 256 and `entityRef` max 512.
  - `@checkstack/notification-pushover-backend`: `apiToken` and `userKey` max 512. `@checkstack/notification-telegram-backend`: `botToken` max 512; `chatId` must be non-empty, max 128.
  - `@checkstack/queue-bullmq-backend`: `host` non-empty max 253; `port` and `concurrency` must be integers; `db` integer 0-255; `keyPrefix` max 128; `password` max 4096.
  - `@checkstack/queue-memory-backend`: `concurrency` integer; `maxQueueSize` integer max 10000000; `heartbeatIntervalMs` integer max 3600000; display name is now "In-memory queue".
  - `@checkstack/cache-memory-backend`: `maxEntries` integer 1-10000000; `sweepIntervalMs` integer max 3600000; display name is now "In-memory cache".
  - `@checkstack/cache-redis-backend`: `password` is now a secret field (redacted on read; existing plaintext values keep loading) with max 4096; `host` max 253; `db` integer 0-255.

  Also: new named exports for testing (`telegramConfigSchemaV1`, `webexConfigSchemaV1`, `smtpConfigSchemaV1`, `ldapConfigV4`, `samlConfigV3`, `githubConfigV2`, action config schemas); the Jira "legacy" wording in comments was removed.

### Minor Changes

- fe5dedc: Freeze the queue and cache backend contracts for 1.0. `api-snapshots/queue.v1.json` and `api-snapshots/cache.v1.json` were regenerated with `--accept-breaking` (the queue and cache RPC shapes below changed inside the unreleased v1).

  New: backends declare what they are. `QueuePlugin.capabilities` (`distributed`, `persistent`, `recurring`, `delay`, `priority`) and `CachePlugin.capabilities` (`distributed`, `persistent`, `stats`, `listEntries`) are required, and the in-process backend declares `isDefault`. The platform never branches on a backend id any more: the settings pages warn for any backend whose `capabilities.distributed` is `false`, the managers start a fresh install on the backend that declares `isDefault` (at most one, and its config must parse `{}`; a second one throws naming both plugins), and the cache runtime panel offers stats and entries from the declared `stats` / `listEntries`. The ids `memory`, `bullmq` and `redis` are persisted data and stay as they are, so stored configuration keeps working.

  New: declared lifecycle and connection tests. `CacheProvider.close?()` replaces the `"stop" in provider` duck typing; `CacheProvider.testConnection?()` and `Queue.testConnection()` answer with a `ConnectionTestOutcome`. New `queue.testConnection` and `cache.testConnection` RPCs and a Test panel on both settings tabs check a draft before it is saved; `setActiveBackend` refuses to switch when the check fails. When the plugin that contributed the ACTIVE backend is uninstalled, the managers close and drop what they built from it, log an error and report `unavailable` (`getActiveState()`, `status` / `unavailableReason` on `getConfiguration`) instead of serving a dead backend; reinstalling the plugin rebuilds it from the stored configuration. A contributor that forgets `contributes: [queueBackendExtensionPoint]` / `[cacheBackendExtensionPoint]` now fails its boot with a clear message (`scripts/extension-point-ordering.test.ts` checks it statically).

  BREAKING CHANGES:

  - `QueuePlugin.createQueue({ name, config, logger })` (was `createQueue(name, config, logger)`) and `CachePlugin.createProvider({ config, logger })` (was `createProvider(config, logger)`). `CreateQueueArgs` and `CreateProviderArgs` are exported.
  - `QueuePlugin` and `CachePlugin` require `capabilities`; `label` and `description` are `Text`, `icon` is optional.
  - `Queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `getRecurringJobDetails({ jobId })` take one object. `EnqueueOptions` and `ScheduleRecurringOptions` are exported. `Queue.testConnection()` returns `Promise<ConnectionTestOutcome>` (was `Promise<void>` that threw).
  - `CacheProvider.get({ key })`, `set({ key, value, ttlMs })`, `delete({ key })`, `deleteByPrefix({ prefix })`, `has({ key })`. `getStats` and `listEntries` are implemented if and only if the plugin declares `capabilities.stats` / `capabilities.listEntries`. `stop()` is replaced by `close()`.
  - `CachedScope` (`@checkstack/cache-utils`): `wrap({ key, loader, ttlMs })`, `wrapMany({ ids, keyFor, loader, ttlMs })`, `wrapManyBatched({ ids, keyFor, load, ttlMs })`, `invalidate({ key })`, `invalidatePrefix({ prefix })` and `onError({ op, error })`.
  - `QueueManager.setActiveBackend({ pluginId, config })` and `CacheManager.setActiveBackend({ pluginId, config })`; both managers gain `testBackend({ pluginId, config })` and `getActiveState()`.
  - `UnrecoverableJobError({ message, cause })` takes one object.
  - `queue.getPlugins` and `cache.getPlugins` answer the shared registry metadata (`label`, `description`, `icon`, ...) plus `capabilities` and `isDefault`: `displayName` is now `label`. `getConfiguration` and `updateConfiguration` add `status` (`active` or `unavailable`) and `unavailableReason`. `PluginConfigForm` in `@checkstack/ui` takes `label` instead of `displayName`.
  - `createMockQueueManager` (`@checkstack/test-utils-backend`) follows the new `Queue` and `QueueManager` shapes.

### Patch Changes

- fe5dedc: Stop registering the vestigial access rules of the cache and queue backend plugins; no procedure or page was gated on them (the settings use `cache.cache.*` and `queue.queue.*`). Stored role grants for them are removed by the existing orphan cleanup at boot.

  BREAKING CHANGES:

  - `cacheMemoryAccessRules`, `cacheRedisAccessRules`, `queueBullmqAccessRules` and `queueMemoryAccessRules` are removed. There is nothing to register; use `cache.cache.*` / `queue.queue.*` to gate cache and queue settings.

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Config forms show labelled choices for the AI model family, DNS record type, HTTP authentication and method, Redis command and the SNMP version, security level and protocols, and duration inputs for the AI spend cap window, the in-memory cache sweep and queue heartbeat intervals and the webhook timeout. Stored values are unchanged. The settings developer guide now describes the `SettingsForm` hints, deep links and guards.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: These plugins can be published again: `1.0.0-rc.3` refused them because `plugin-pack` found plugin metadata problems. The container, RCON and SSH health-check plugins now give their metadata a display name ("Container health check", "RCON health check", "SSH health check"). The Redis cache, in-memory cache, in-memory queue and BullMQ queue plugins define their metadata, with a display name, once in their common package, and the backend reuses it.

  BREAKING CHANGES:

  - The unused `cacheRedisPluginId`, `cacheMemoryPluginId`, `queueMemoryPluginId` and `queueBullmqPluginId` exports are removed. Use `pluginMetadata.pluginId` from the same package.

- fe5dedc: Admin screens say what things are, not how they are stored.

  - The Plugins and About pages list features by their readable title, with package names and versions behind a disclosure. A new test fails if a package name or "monorepo" shows outside it.
  - Secret detail validates the name before any request and shows "not found" for an invalid one. Secrets, backend setup and the phone layout use plain words.
  - The offline bundle dedupes artifacts, shows the owning feature, a readable size and a title for every row.
  - MCP settings, sessions, users, roles, teams, applications and sign-in copy are plain language. The sessions list is capped, people cannot be given the Applications role, and AI agent setup explains itself when MCP is off.
  - GitOps provenance shows entity titles and kinds (new nullable `entityTitle` column, backfilled on the next sync) and plain deletion-policy labels.
  - The command palette uses each page's own icon, hides repeated context and hides keyboard hints on touch screens.
  - Password fields get a show/hide toggle. Appearance motion and settings section links behave consistently.

- fe5dedc: Queue and cache settings say how things are, in plain words:

  - One line shows the state ("Working, 12 jobs waiting") and at most one notice follows.
  - Before you save, one sentence says what happens to waiting jobs or to cached data.
  - The chosen queue and cache are shown by name instead of by their technical id.
  - Failed jobs fit a tablet without scrolling sideways. Entries and tips are under "Advanced".
  - "Queue lag" is now called "Too many waiting jobs".

  `registryEntryName` in `@checkstack/common` gives the readable name of a registered option.

  BREAKING CHANGES:

  - `@checkstack/queue-frontend` no longer exports `QueueLagAlert`. The queue page and the chip on Home show the same information.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/cache-memory-common@1.0.0
  - @checkstack/cache-api@1.0.0

## 0.3.45

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0

## 0.3.44

### Patch Changes

- @checkstack/backend-api@0.37.1

## 0.3.43

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [4a4dce4]
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/cache-api@0.3.23
  - @checkstack/cache-memory-common@0.2.21

## 0.3.42

### Patch Changes

- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/common@0.24.1
  - @checkstack/cache-api@0.3.22
  - @checkstack/cache-memory-common@0.2.20

## 0.3.41

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4

## 0.3.40

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3

## 0.3.39

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2

## 0.3.38

### Patch Changes

- @checkstack/backend-api@0.35.1

## 0.3.37

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/cache-api@0.3.21
  - @checkstack/cache-memory-common@0.2.19

## 0.3.36

### Patch Changes

- @checkstack/backend-api@0.34.1

## 0.3.35

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/backend-api@0.34.0
  - @checkstack/common@0.23.0
  - @checkstack/cache-api@0.3.20
  - @checkstack/cache-memory-common@0.2.18

## 0.3.34

### Patch Changes

- Updated dependencies [d00e099]
  - @checkstack/backend-api@0.33.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/common@0.22.0
  - @checkstack/cache-memory-common@0.2.17

## 0.3.33

### Patch Changes

- @checkstack/backend-api@0.32.1

## 0.3.32

### Patch Changes

- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0

## 0.3.31

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/backend-api@0.31.1

## 0.3.30

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/backend-api@0.31.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/cache-memory-common@0.2.17

## 0.3.29

### Patch Changes

- Updated dependencies [390d9cf]
  - @checkstack/backend-api@0.30.0

## 0.3.28

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1
  - @checkstack/cache-api@0.3.18
  - @checkstack/cache-memory-common@0.2.16

## 0.3.27

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/common@0.20.0
  - @checkstack/cache-api@0.3.17
  - @checkstack/cache-memory-common@0.2.15

## 0.3.26

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0

## 0.3.25

### Patch Changes

- @checkstack/backend-api@0.27.1

## 0.3.24

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/cache-api@0.3.16
  - @checkstack/cache-memory-common@0.2.14

## 0.3.23

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/backend-api@0.26.1
  - @checkstack/cache-api@0.3.15
  - @checkstack/cache-memory-common@0.2.13

## 0.3.22

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/cache-memory-common@0.2.12
  - @checkstack/cache-api@0.3.14
  - @checkstack/common@0.17.0

## 0.3.21

### Patch Changes

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/backend-api@0.25.0
  - @checkstack/common@0.17.0
  - @checkstack/cache-api@0.3.14
  - @checkstack/cache-memory-common@0.2.11

## 0.3.20

### Patch Changes

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1

## 0.3.19

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0

## 0.3.18

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/cache-api@0.3.13
  - @checkstack/cache-memory-common@0.2.10

## 0.3.17

### Patch Changes

- Updated dependencies [6005271]
  - @checkstack/backend-api@0.22.0

## 0.3.16

### Patch Changes

- @checkstack/backend-api@0.21.7

## 0.3.15

### Patch Changes

- @checkstack/backend-api@0.21.6

## 0.3.14

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/common@0.15.0
  - @checkstack/cache-memory-common@0.2.9
  - @checkstack/cache-api@0.3.12

## 0.3.13

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4

## 0.3.12

### Patch Changes

- @checkstack/backend-api@0.21.3
- @checkstack/cache-api@0.3.11
- @checkstack/common@0.14.1
- @checkstack/cache-memory-common@0.2.8

## 0.3.11

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/backend-api@0.21.2
  - @checkstack/cache-api@0.3.11
  - @checkstack/cache-memory-common@0.2.8

## 0.3.10

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/cache-api@0.3.10
  - @checkstack/cache-memory-common@0.2.7

## 0.3.9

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
  - @checkstack/cache-api@0.3.9
  - @checkstack/cache-memory-common@0.2.6

## 0.3.8

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0
  - @checkstack/cache-api@0.3.8

## 0.3.7

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
  - @checkstack/backend-api@0.19.0
  - @checkstack/cache-api@0.3.7

## 0.3.6

### Patch Changes

- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/cache-memory-common@0.2.5
  - @checkstack/cache-api@0.3.6

## 0.3.5

### Patch Changes

- @checkstack/backend-api@0.17.1
- @checkstack/cache-api@0.3.5

## 0.3.4

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/cache-memory-common@0.2.4
  - @checkstack/cache-api@0.3.4

## 0.3.3

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/cache-api@0.3.3

## 0.3.2

### Patch Changes

- Updated dependencies [1909a61]
- Updated dependencies [b33fb4d]
  - @checkstack/backend-api@0.15.3
  - @checkstack/cache-api@0.3.2

## 0.3.1

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/backend-api@0.15.2
  - @checkstack/cache-memory-common@0.2.3
  - @checkstack/cache-api@0.3.1

## 0.3.0

### Minor Changes

- aa89bc5: Replace the bespoke `registerInfrastructureTab()` registry with a standard
  slot-extension contract (`InfrastructureTabsSlot` from
  `@checkstack/infrastructure-common`). Plugins now contribute infrastructure
  tabs via `createSlotExtension`, depending only on the slot owner.

  The slot system in `@checkstack/frontend-api` gains a second type parameter
  on `createSlot<TContext, TMetadata>` so extensions can declare typed static
  metadata at registration time (label, icon, access rules, ordering for the
  infrastructure tab bar). A new `useSlotExtensions(slot)` hook returns typed
  extensions and subscribes to plugin lifecycle changes.

  Each tab body now stacks a **Runtime** sub-section (live state, read-only)
  on top of a **Configuration** sub-section (settings, gated by `canUpdate`).

  **Queue runtime panel.** Surfaces aggregated counts (pending / processing /
  completed / failed) plus three sub-tabs of recent jobs: **Active**, **Recent
  failed** (with the failure message), and **Recent completed** (with
  duration). Job payloads are deliberately not surfaced — they may carry
  secrets and need a separate manage-access gate to be shown.

  To support this, `Queue<T>` gains a required `listJobs(opts)` method
  returning `JobSummary[]` (no payloads), and `QueueStats` gains a
  `scope: "instance" | "cluster"` field. The in-memory queue keeps rolling
  ring buffers (200 entries) for completed/failed history and tracks active
  jobs by id; BullMQ uses native `getJobs`. `QueueManager.listJobs` aggregates
  across queues and sorts (most-recent-first for terminal states, FIFO for
  active/waiting/delayed).

  **Cache runtime panel.** Lists the top N entries by size (or by recency) so
  operators can debug a cache filling up. Values are deliberately omitted —
  PII / secret risk. Backends opt in via an optional `listEntries?` method on
  `CacheProvider`; non-supporting backends return `{ supported: false }` and
  the UI renders a "not supported by this backend" hint. The in-memory cache
  implements it using its existing per-entry byte tracking.

  `CacheStats` also gains `scope: "instance" | "cluster"`.

  **Multi-instance scope warning.** A new `<InstanceScopeBanner>` component in
  `@checkstack/ui` renders a yellow banner above any runtime panel whose
  backend reports `scope: "instance"` — i.e. in-memory queue or cache running
  in a horizontally scaled deployment. The banner explains the metrics are
  local to the responding replica and recommends switching to a clustered
  backend (Redis-backed queue / cache) for cluster-wide visibility.

  **Bug fix — stable cache provider proxy.** `CacheManagerImpl.getProvider()`
  now returns a single stable proxy that delegates to whatever provider is
  currently active. Previously, consumers of `createCachedScope` (and any
  direct `cacheManager.getProvider()` caller) captured the active provider
  reference at plugin-init time. After any `setActiveBackend` call — including
  saving the same memory config in the new Cache tab, which reconstructs the
  in-memory cache — those scopes wrote to an orphaned old provider while the
  runtime panel read stats from the new (empty) one, making the runtime panel
  appear to report 0 keys. With the proxy, all consumers share a single stable
  identity and writes always land in the active provider.

  **Bytes tracking on the in-memory cache.** `InMemoryCache.getStats().sizeBytes`
  now returns a running approximation (UTF-8 bytes of the key plus
  `v8.serialize(value).byteLength`, with a JSON fallback) that's kept in sync
  across all eviction paths. Treat the number as a sanity gauge; it doesn't
  include `Map` per-entry overhead.

  **Pagination.** Both `Queue<T>.listJobs` and `CacheProvider.listEntries?`
  are offset-paginated. Inputs gain an `offset: number`; outputs change to
  `{ items, total: number | null, hasMore: boolean }`. `total` is nullable
  so backends that can't compute it cheaply still paginate via `hasMore`.
  The UI uses the existing `<Pagination>` component with a 25-row default
  page size. `QueueManager.listJobs` aggregates by over-fetching
  `[0, offset+limit)` per queue, merge-sorting, then slicing the window —
  optimal for the single-queue case, acceptable for the multi-queue case
  within the UI's reasonable page-depth bounds. BullMQ uses native offset
  ranges via `getJobs(types, start, end)` plus `getJobCounts` for `total`.

  **Pending tab.** The Queue runtime panel exposes a virtual `"pending"`
  state (waiting ∪ delayed, FIFO). It's now the default sub-tab, since
  "what's queued up?" is the most common question. Per-row state is shown
  when viewing the combined list.

  **Recurring schedules visible under Pending.** Cron- and interval-based
  recurring jobs (e.g. healthchecks) are surfaced under Pending/Delayed
  between fires, with a `nextRunAt` countdown column and a "(recurring)"
  label. `JobSummary` gains optional `nextRunAt: Date` and `recurring:
boolean` fields. The in-memory queue synthesises these rows from its
  `recurringJobs` registry; BullMQ already materialises the next fire of
  each scheduler as a delayed job and we now surface its trigger time and
  the `repeatJobKey`-derived `recurring` flag.

  **Bug fix — drop hook emits with no listeners.** `EventBus.emit` no
  longer enqueues a job when zero listeners (distributed or instance-local)
  are registered for the hook. Previously, hooks like
  `core.plugin.initialized` — emitted on every plugin init but subscribed
  to by nothing in the core repo — accumulated one waiting job per emit
  forever. The in-memory queue's `processNext` short-circuits when there
  are zero consumer groups, so its post-loop cleanup never ran for these
  orphaned jobs. The fix drops the emit at the source and logs a debug
  line. Note: in distributed deployments using a Redis-backed queue, this
  means a subscriber on another replica won't receive an event if no
  replica that emits it has a local listener. Plugins needing cross-process
  delivery must register their listener on every replica that should
  receive the hook.

  **Breaking notes (treated as minor under beta semantics)**:

  - `@checkstack/infrastructure-common` removes `registerInfrastructureTab`
    and `getInfrastructureTabs`; former callers must register an extension
    into `InfrastructureTabsSlot`.
  - `@checkstack/queue-api`'s `Queue<T>` interface requires the new
    `listJobs(opts)` method returning `ListJobsResult` (paginated). Both
    bundled queue backends (memory, BullMQ) are updated; out-of-tree
    implementations will need to add it.
  - `QueueStats` and `CacheStats` add a required `scope` field.
  - `CacheProvider.listEntries?` (when implemented) now returns
    `ListEntriesResult` instead of `CacheEntrySummary[]`.
  - `JobState` adds a `"pending"` variant.

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [aa89bc5]
  - @checkstack/common@0.9.0
  - @checkstack/cache-api@0.3.0
  - @checkstack/backend-api@0.15.1
  - @checkstack/cache-memory-common@0.2.2

## 0.2.4

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/backend-api@0.15.0
  - @checkstack/common@0.8.0
  - @checkstack/cache-memory-common@0.2.1
  - @checkstack/cache-api@0.2.4

## 0.2.3

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/cache-api@0.2.3
  - @checkstack/common@0.7.0
  - @checkstack/cache-memory-common@0.2.0

## 0.2.2

### Patch Changes

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/backend-api@0.14.0
  - @checkstack/cache-api@0.2.2

## 0.2.1

### Patch Changes

- @checkstack/backend-api@0.13.1
- @checkstack/cache-api@0.2.1

## 0.2.0

### Minor Changes

- 8d1ef12: ## Per-entity caching with single-flight + safe invalidation across the dashboard hot paths

  ### `@checkstack/cache-api`

  - **Breaking** for backend implementors: `CacheProvider` now requires `deleteByPrefix(prefix: string): Promise<number>` for family-level invalidation. The in-memory provider implements it; downstream providers (Redis, etc.) must add it before upgrading.
  - `createScopedCache` forwards `deleteByPrefix` and keeps prefixes scoped to the calling plugin.

  ### `@checkstack/cache-utils` (new package)

  High-level read-through caching helpers built on `CacheProvider`:

  - `createCachedScope({ cacheManager, pluginId })` returns a scope with `wrap`, `wrapMany`, `invalidate`, and `invalidatePrefix`.
  - **Single-flight**: concurrent cache misses for the same key share one loader.
  - **Per-entity bulk caching** via `wrapMany` so list/bulk RPCs cache by id rather than by the full input shape — overlapping callers share entries and invalidation stays exact.
  - **Race-safe invalidation** via per-key epoch counters: a loader started before a mutation cannot repopulate the cache with stale data after the mutation invalidates it. The mutation invariant is `db.write → cache.invalidate (await) → signals.emit`.
  - Cache failures fall through to the loader so a cache outage cannot break reads.

  ### `@checkstack/backend`

  - The internal null `CacheProvider` (used when no cache backend is configured) now implements the new `deleteByPrefix` method as a no-op. Patch bump only — no behavior change for existing callers.

  ### `@checkstack/healthcheck-backend`

  - `getSystemHealthStatus` and `getBulkSystemHealthStatus` now read through a per-system cache (`healthcheck:status:<systemId>`), eliminating N database queries per dashboard refresh for unchanged systems.
  - Mutation paths (configuration CRUD, system associations, satellite ingest, queue-driven check runs, system/satellite removal hooks) invalidate affected keys before broadcasting their signals so frontend refetches always observe fresh data.

  ### `@checkstack/incident-backend`

  - `listIncidents`, `getIncident`, `getIncidentsForSystem`, and `getBulkIncidentsForSystems` now read through a scoped cache:
    - per-incident at `incident:<id>`
    - per-system at `system:<systemId>`
    - per-filter-shape at `list:<stable-stringify(filters)>` for the few list shapes the dashboard polls
  - Mutations (`createIncident`, `updateIncident`, `addUpdate`, `resolveIncident`, `deleteIncident`) invalidate the incident, every affected system, and every cached list before broadcasting `INCIDENT_UPDATED`.
  - The catalog `systemDeleted` cleanup hook drops that system's cached entries.

  ### `@checkstack/maintenance-backend`

  - `listMaintenances`, `getMaintenance`, `getMaintenancesForSystem`, and `getBulkMaintenancesForSystems` use the same per-entity / per-system / per-filter-shape pattern as incidents.
  - Mutations (`createMaintenance`, `updateMaintenance`, `addUpdate`, `closeMaintenance`, `deleteMaintenance`) invalidate before broadcasting `MAINTENANCE_UPDATED`.

  ### `@checkstack/catalog-backend`

  - Topology reads (`getEntities`, `getSystems`, `getSystem`, `getGroups`, `getSystemGroupIds`) cache under the `entity:` family (25s TTL).
  - Views (`getViews`) and per-system contacts (`getSystemContacts`) cache in their own families.
  - System / group / membership mutations drop the entire `entity:` family (every reader joins the same tables); view and contact mutations drop only their respective scopes.

  ### `@checkstack/slo-backend`

  - `listObjectives`, `getObjective`, `getObjectivesForSystem`, and `getBulkObjectivesForSystems` cache results including the expensive `engine.computeStatus` output.
  - Per-entity caching for the bulk handler so dashboards with overlapping system sets share entries.
  - Mutations (`createObjective`, `updateObjective`, `deleteObjective`) invalidate before broadcasting `SLO_STATUS_CHANGED`.

  ### `@checkstack/anomaly-backend`

  - New `router-cache.ts` adds a cache scope distinct from the existing detector baseline cache, keyed by stable filter hash.
  - `getAnomalies` and `getAnomalyBaselines` cache through this scope (15s TTL).
  - The detector invalidates the router cache before broadcasting `ANOMALY_STATE_CHANGED` on every state transition (suspicious/anomaly/recovered).
  - Config mutations also invalidate.

  ### `@checkstack/notification-backend`

  - `getUnreadCount`, `getNotifications`, and `getSubscriptions` cache per-user.
  - `markAsRead`, `deleteNotification`, `notifyUsers`, and `notifyGroups` invalidate every affected user's cache before sending realtime signals to that user.
  - `subscribe` and `unsubscribe` invalidate the user's subscription cache.

  ### `@checkstack/announcement-backend`

  - `getActiveAnnouncements` caches per-user (or anonymous) and per-`includeDismissed` flag (45s TTL — admin-driven, slowly changing).
  - `listAllAnnouncements` caches under a single key.
  - `dismissAnnouncement` only drops that user's cache; `createAnnouncement`, `updateAnnouncement`, `deleteAnnouncement` drop every user's cache before broadcasting `ANNOUNCEMENT_UPDATED`.
  - The auth `userDeleted` cleanup hook drops that user's cached entries.

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/cache-memory-common@0.2.0
  - @checkstack/common@0.7.0
  - @checkstack/cache-api@0.2.0
  - @checkstack/backend-api@0.13.0
