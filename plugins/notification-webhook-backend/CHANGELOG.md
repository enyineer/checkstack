# @checkstack/notification-webhook-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/notification-backend-api@1.0.1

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

### Minor Changes

- fe5dedc: Render notifications natively and safely on every channel from one shared model.

  - `NotificationPayload` gains optional `fields`, `source`, `timestamp` and `imageUrl`. `toRichNotification` and the escaping helpers in `@checkstack/notification-backend` validate and bound them once.
  - Discord: severity-coloured embed, linked title, fields, footer, timestamp and `allowed_mentions` none.
  - Slack: Block Kit with fallback text and neutralised `<!channel>`.
  - Teams: Adaptive Card with facts and an action button.
  - Telegram: HTML parse mode, bold title, severity emoji, inline link button, previews off, 4096 limit.
  - Email: facts table, source / time line, image, http(s)-only links, safe `From` and subject headers, full plain-text part.
  - Webhook: additive optional `source`, `fields`, `occurredAt`, `imageUrl` (version stays 1).
  - Pushover, Gotify, Webex, Backstage: same content within each service's limits.

- fe5dedc: Serve team channels: a team manager can point a team's alerts at a webhook endpoint, a Slack or Discord channel webhook, a Telegram group or a shared mailbox. The description shown in lists never includes the webhook token.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Webhook channels fail more calmly.

  - A short DNS problem no longer loses the message: the send is repeated like any other network failure. An address that is refused is not repeated.
  - Log lines about a refused webhook name only its host, not the whole address.
  - An answer from a webhook, Gotify or Backstage server is read only up to a limit.

  For channel authors: a failed `validateWebhookUrl` now carries `failure`, to pass on in your result. New helpers: `urlHostForLog` and `readErrorText`. `createWebhookFetch` takes `maxResponseBytes` (default 1 MiB).

- fe5dedc: Config fields are grouped into setup sections with help text; stored configuration is unchanged.
- fe5dedc: The webhook channel's setup text no longer says that private addresses are blocked: only the Checkstack server itself, link-local and cloud-metadata addresses are. The API docs of `createIncident` name the access it really needs: the Responder role on each referenced system, not manage.
- fe5dedc: Config forms show labelled choices for the AI model family, DNS record type, HTTP authentication and method, Redis command and the SNMP version, security level and protocols, and duration inputs for the AI spend cap window, the in-memory cache sweep and queue heartbeat intervals and the webhook timeout. Stored values are unchanged. The settings developer guide now describes the `SettingsForm` hints, deep links and guards.
- fe5dedc: The webhook URL of a Slack, Discord or webhook channel is a secret field, for people and for teams.

  It is encrypted at rest and no longer returned to the browser, the API or AI tools. Saved channels keep working: a stored URL is encrypted after the upgrade without a save, and the edit form shows it as stored. Leave the field blank to keep it.

- fe5dedc: Honors the vendor's rate-limit retry hint on HTTP 429. `parseRetryAfter` in `@checkstack/backend-api` reads a vendor JSON body (Discord `retry_after`, Telegram `parameters.retry_after`) or the `Retry-After` header (seconds or HTTP date), clamps it to 1 second to 1 hour and defaults to 60 seconds. `postJson` returns it as `retryAfterMs` on a 429, and the Slack (webhook and bot), Discord, Microsoft Teams, Webex, Pushover, Telegram, Gotify and webhook strategies pass it on as `NotificationDeliveryResult.retryAfterMs` so the queue waits as long as the vendor asked.
- fe5dedc: Server addresses of connections, channels and the Vault store are marked as
  destinations, so changing one asks for the saved secret again. A refused Vault
  save now says this at the credential field.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Migrate to the one-phase init, scoped extension-point handles and `implementContract`. Registered ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: A notification a channel could not take is sent again.

  When a channel is down or asks to slow down, the message is repeated after 15 seconds, one minute and five minutes, or later when the channel says so. A failure another try cannot fix (a wrong token, a deleted channel, a person who blocked the bot) is not repeated. A message that a newer one has overtaken is dropped, so "down" never arrives after "recovered". Every try is a row under Delivery attempts, and the delivery failed event says with `willRetry` whether another try follows.

  For channel authors: return `failure` (`failureOfStatus({ status })` maps an HTTP status) and `retryAfterMs`. `postJson` returns both.

- fe5dedc: Plain-language pass over automation, integrations, notifications, the assistant, on-call and voice, from the pre-release visual QA.

  - Phone providers (SIP, Twilio) and the OpenAI-compatible connection are grouped into sections with plain labels and help; protocol fields sit under "Advanced". Settings validation messages are plain sentences.
  - Notification channel setup shows the real Acknowledge button address with a Copy button instead of a plugin-id placeholder. Failed sends use one shared wording (`egressErrorText`), so a DNS or connection failure never reaches a person as `getaddrinfo ENOTFOUND`.
  - Email: the SMTP username is a plain field instead of a masked secret. A data migration (version 3) decrypts the stored username; nothing is lost. `@checkstack/backend-api` exports `withDecryptedField` for such migrations.
  - Automation run detail: readable timestamps, no `trigger.payload` or step-id jargon, a breadcrumb that names the automation. Editor summaries read as sentences.
  - On-call: unified timeline order and time format, readable time zones, clearer escalation labels, the page notification says "View on-call page" and never falls back to a raw system id.
  - Voice: call script preview describes steps in words, "step" replaces "node", settings sections are reachable through tabs.
  - Assistant: labeled change mode, a "Connect an AI provider" action when no connection exists, "Assistant skills" title.
  - American English throughout ("canceled", "organization", "behavior").

- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: Forms and editors say what they need and leave your data alone.

  - After a failed save every empty field says what to enter or choose, and the save bar names the first one and goes there. Before that nothing is red.
  - Opening a record no longer shows it as changed, and nothing is written until you save. This also covers records that were saved before a setting existed.
  - A field that may stay empty shows "Optional" after its label, once, in the same way everywhere.
  - Sign-in, registration, password and profile forms report a missing or wrong value in red text under the field, not in the browser's own message.

- fe5dedc: Clearer texts when you set up a channel or a connection, and in alerts.

  - Setup guides name the field to fill in instead of "the field above", and start with the first step.
  - The help of a field says something its label does not. Azure AD is now called Microsoft Entra ID.
  - An escalated on-call alert keeps its title and adds "(escalated)". A satellite that returns is announced as "Satellite EU West is back online", without its region code.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/notification-backend-api@1.0.0

## 0.1.19

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0
  - @checkstack/notification-backend@1.8.18

## 0.1.18

### Patch Changes

- @checkstack/notification-backend@1.8.17

## 0.1.17

### Patch Changes

- @checkstack/backend-api@0.37.1
- @checkstack/notification-backend@1.8.16

## 0.1.16

### Patch Changes

- Updated dependencies [698bd63]
  - @checkstack/notification-backend@1.8.15

## 0.1.15

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [4a4dce4]
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/notification-backend@1.8.14

## 0.1.14

### Patch Changes

- b946952: Close the DNS-rebind window on notification delivery to user-supplied URLs.

  The Webhook, Discord, Slack, Gotify, and Backstage channels now deliver through the new `createWebhookFetch` helper (exported from `@checkstack/notification-backend`), built on the platform guarded fetch: the host is resolved once, validated against the same webhook egress denylist as `validateWebhookUrl`, and the connection is pinned to exactly the validated IP. A short-TTL name can no longer pass the pre-flight with a public address and then connect to loopback or the cloud-metadata endpoint. Any 3xx response still fails the delivery closed instead of being followed.

  `postJson` accepts a new optional `fetchImpl`, and each of these strategies is now built by a factory that takes an optional `egress` seam (`lookupFn` / `fetchImpl`) so tests no longer need real DNS. No configuration change is required; deliveries through an `HTTP(S)_PROXY` keep using the proxy as before.

- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/notification-backend@1.8.13
  - @checkstack/common@0.24.1

## 0.1.13

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/notification-backend@1.8.12

## 0.1.12

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3
  - @checkstack/notification-backend@1.8.11

## 0.1.11

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2
  - @checkstack/notification-backend@1.8.10

## 0.1.10

### Patch Changes

- @checkstack/notification-backend@1.8.9

## 0.1.9

### Patch Changes

- @checkstack/notification-backend@1.8.8
- @checkstack/backend-api@0.35.1

## 0.1.8

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/notification-backend@1.8.7

## 0.1.7

### Patch Changes

- @checkstack/notification-backend@1.8.6
- @checkstack/backend-api@0.34.1

## 0.1.6

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/backend-api@0.34.0
  - @checkstack/common@0.23.0
  - @checkstack/notification-backend@1.8.5

## 0.1.5

### Patch Changes

- @checkstack/backend-api@0.33.0
- @checkstack/common@0.22.0
- @checkstack/notification-backend@1.8.4

## 0.1.4

### Patch Changes

- @checkstack/notification-backend@1.8.3

## 0.1.3

### Patch Changes

- Updated dependencies [d00e099]
  - @checkstack/backend-api@0.33.0
  - @checkstack/common@0.22.0
  - @checkstack/notification-backend@1.8.2

## 0.1.2

### Patch Changes

- @checkstack/notification-backend@1.8.1
- @checkstack/backend-api@0.32.1

## 0.1.1

### Patch Changes

- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/notification-backend@1.8.0

## 0.1.0

### Minor Changes

- 43e4484: Add a generic outgoing webhook notification channel. Each user registers their
  own URL; Checkstack POSTs a stable, versioned JSON envelope for every
  notification they are subscribed to. User-supplied URLs are guarded against SSRF
  with the platform egress guard (blocking loopback, `0.0.0.0/8`, cloud-metadata,
  link-local, and IPv6 ULA hosts, while allowing internal RFC1918 receivers) plus
  `redirect: "error"`, and an optional shared secret enables HMAC-SHA256 request
  signing via the `X-Checkstack-Signature` header.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/backend-api@0.31.1
  - @checkstack/notification-backend@1.7.0
