# @checkstack/auth-ldap-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/auth-backend-api@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/backend-api@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Sign-ins are never linked to an existing user by email. An LDAP, SAML or GitHub identity that is not connected yet but whose email belongs to an existing user creates an admin-approved link request (Settings > Organization > Teams and access > Link requests); users connect further sign-in methods themselves under Settings > Profile > Sign-in methods (OAuth via `linkSocial`, SAML via RelayState, LDAP via the connect form). Users an admin created who never signed in are connected on their first sign-in. Email addresses become verified when the identity provider asserts the stored address (never for `@ldap.local` placeholders), and admins can mark them verified (single and bulk). Approvals, denials, connects and verifications are recorded in an identity audit log. Disabling a sign-in strategy is refused when no administrator could sign in afterwards, and `bun run auth:break-glass` re-enables password login or approves a link request from the command line.

  BREAKING CHANGES:

  - `linkExistingAccountsByEmail` is removed from the LDAP (config v5) and SAML (config v4) strategy configs; stored configs are migrated and the field dropped.
  - `upsertExternalUser` no longer accepts `linkExistingAccountsByEmail` and fails with `FORBIDDEN` when it creates a link request. Pass `linkIntent` from a Connect and `emailIsPlaceholder` for a synthesized email; the output adds `linked`.
  - GitHub (better-auth) no longer links an OAuth account to an existing user implicitly.
  - `getEnabledStrategies` returns the new required field `supportsConnect`; `getUsers` returns `emailVerified` and `invitedPending`; `getCurrentUserProfile` returns `emailVerified` and `emailIsPlaceholder`.
  - `updateStrategy` fails with `PRECONDITION_FAILED` when disabling a strategy would lock every administrator out.
  - `AuthStrategy` gains an optional `supportsLinkIntent`.
  - `@checkstack/auth-ldap-backend` exports `ldapConfigV5` and `ldapStrategy` instead of `ldapConfigV4`; `@checkstack/auth-saml-backend` exports `samlConfigV4` and `samlStrategy` instead of `samlConfigV3`.

- fe5dedc: Every registry is built on the owned registry: duplicate ids throw naming both plugins, spoofed namespaces are rejected where contributors pass qualified ids (embed, status-page, command, problems, tips, dashboards), and an uninstalled plugin's contributions are removed.

  BREAKING CHANGES:

  - A duplicate registration now throws instead of overwriting or keeping the first (queue and cache backends, secret backends, storage adapters, auth strategies, readiness probes, satellite capabilities, status-page widgets, voice engines, AI system scope, health-state provider, template filters).
  - Integration providers implement `testConnection({ config })` and return `ConnectionTestOutcome`.
  - Registry classes take `{ ..., owner }` object arguments; the extension point handles are unchanged.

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

- fe5dedc: Auth 1.0 contract freeze: a sign-in method is a registry definition, and a new OAuth or OIDC provider needs no core edit.

  - New `@checkstack/auth-backend-api` holds everything a strategy plugin imports: `AuthStrategy`, `authStrategyExtensionPoint`, `linkCodeChannelExtensionPoint` and its provider types, `runStrategyTest`, `oauthCallbackUrl`, and the helpers `linkPendingResponse`, `redirectToAuthError`, `resolveClientIp`, `trustedProxyHopsFromEnv`. Strategy plugins and notification-backend and triage-backend depend on it instead of `@checkstack/auth-backend`.
  - `AuthStrategy` extends `RegistryDefinition`: `label`, `description`, `icon`, `order`, `category`, `docsUrl`, `keywords`, `deprecated` and a versioned `config`. Behaviour is declared, never decided by id: `kind` (`local-credential`, `oauth`, `external`), `defaultEnabled`, `requiresManualRegistration`, `supportsLinkIntent`. The platform has no `=== "credential"` branch left; `scripts/auth-strategy-contract.test.ts` guards it.
  - Generic OAuth/OIDC: `oauth: { protocol: "generic", describe({ config }) }` describes any provider and the platform wires better-auth's generic OAuth plugin for it (sign-in, callback and Connect included).
  - The client flow and its form fields are declared once in `@checkstack/auth-common` (`AuthClientFlow`, `AuthFormField`, labels are `Text`), served unchanged, and open: a field `type` is a string, a `custom` flow is rendered by a `SignInMethodSlot` filler of the strategy's frontend plugin, and the login page shows a flow it does not know as unavailable.
  - `setup({ baseUrl })` replaces `setupUrls` (async, returns `{ urls, instructions? }`); new `onConfigChanged` and `dispose`; the strategy registry is an owned registry (a duplicate id throws naming both plugins, an uninstalled plugin's strategy leaves and is disposed). A new strategy id must be qualified `<pluginId>.<id>`; the persisted built-in ids `credential`, `github`, `ldap` and `saml` are unchanged and reserved for their own plugins, so stored configs, accounts and identity-provider callback URLs keep working. Stored configs are read through the strategy's `Versioned` config (the AI dry run now serves `configOf`).
  - `upsertExternalUser` refuses a `providerId` the calling plugin did not register as an external strategy; `getOwnStrategyConfig` resolves the caller's strategy from the registry (new optional `strategyId`) instead of guessing it from the plugin id.
  - Link-code delivery: providers have an `id`, channels declare `requiresVerifiedEmail` (the platform no longer special-cases `kind: "email"`), `kind` is an open string, failures are `{ ok: false, code, message? }`, message text is `Text`.
  - `ResourceResolver.search` returns `{ items, total? }` (every resolver updated) and `auth.searchResources` serves `subtitle`, `icon`, `url`, `archived` and `total`; `ResourceResolver.readAccessRuleId` is `readAccess` (the `AccessRule`).
  - Better-auth's password account provider id is the constant `PASSWORD_ACCOUNT_PROVIDER_ID` with `isPasswordAccountProvider` in `@checkstack/auth-common`; the platform no longer compares account provider ids to a literal.
  - Settings search keywords for the sign-in pages are derived from the registered strategies; the static page definitions name no vendor.
  - `AuthenticationStrategy` is `RequestAuthenticator` and `hostServices.authenticationStrategy` is the typed `hostServices.requestAuthenticator`.

  BREAKING CHANGES:

  - `@checkstack/auth-backend` no longer exports `authStrategyExtensionPoint`, `AuthStrategyExtensionPoint`, `linkCodeChannelExtensionPoint`, the link-code types, `linkPendingResponse`, `redirectToAuthError`, `buildAuthErrorUrl`, `encodeAuthError`, `resolveClientIp`, `trustedProxyHopsFromEnv`, `parseTrustedProxyHops`, `TRUSTED_PROXY_HOPS_ENV` or `authHooks`. Import them from `@checkstack/auth-backend-api` (`authAuditHooks.personalAccessTokenChanged` moved to `@checkstack/auth-common`; `auth.config.reload-requested` is internal). `redirectToAuthError`, `buildAuthErrorUrl` and `encodeAuthError` take one object argument.
  - `AuthStrategy`, `AuthStrategySetupUrl`, `AuthStrategyRegistry`, `AuthStrategyMigrationChain` and `AuthClientFlow` left `@checkstack/backend-api`. `displayName` is `label`; `configVersion`, `configSchema` and `migrations` are `config: Versioned`; `requiresManualRegistration` is optional (default by `kind`); `kind` is required; the `credential` client flow is removed (a password method is `kind: "local-credential"`); `setupUrls` is `setup`; `adminInstructions` and labels are `Text`.
  - `auth.getStrategies` and `auth.getEnabledStrategies` serve the shared registry fields: `displayName` is `label`, and every entry has `kind`. The client flow `oauth` carries no `credential` variant; form fields gained `description`, `autocomplete`, `required` and an open `type`. `auth.getOwnStrategyConfig` takes an optional input. `LinkCodeChannel.kind` is an open string.
  - `LinkCodeChannelProvider` requires an `id`; `LinkCodeDeliveryResult` failures are `{ ok: false, code, message? }`; a channel that must be backed by the verified email declares `requiresVerifiedEmail`.
  - A third-party strategy id must be `<pluginId>.<id>`; `upsertExternalUser` fails with `FORBIDDEN` for a provider the caller did not register. With no `local-credential` strategy installed, password sign-in is off (it used to default to on).
  - `ResourceResolver.search` resolves `{ items, total? }` instead of an array; `ResourceResolver.readAccessRuleId` is `readAccess: AccessRule`. `AuthenticationStrategy` and `hostServices.authenticationStrategy` are renamed `RequestAuthenticator` and `hostServices.requestAuthenticator`.
  - `auth.searchResources` and `auth.searchShareableResources` output items carry optional `subtitle`, `icon`, `url`, `archived` and the response an optional `total` (additive on the wire; accepted with `--accept-breaking` for the renamed strategy DTO fields).

  Stored data is unchanged: strategy ids, config rows, `account.providerId` and identity-provider callback URLs are the same, so no migration is needed.

### Minor Changes

- fe5dedc: LDAP sign-in recognizes people reliably.

  - A person is the same account however they write their name. The **Username attribute** setting now has an effect: its value identifies the person, without regard to letter case. Existing accounts are found and keep working.
  - A search filter that matches several people refuses the sign-in instead of trying the first one. If your filter is not unique, make it match a unique attribute.
  - With **Create users when they first sign in** switched off, somebody who already has an account can sign in even when their email address in the directory changed.
  - The limit on failed sign-ins (LDAP and email) also holds for attempts sent at the same moment. Custom sign-in plugins use `reserveLoginAttempt` and `releaseLoginAttempt` for this; the older procedures still work.
  - `upsertExternalUser` accepts `createIfMissing` and `previousAccountIds`.
  - A SAML response is accepted once in every server time zone.

- fe5dedc: Only an administrator can change the settings of an external sign-in method (LDAP, SAML, GitHub or another provider). Somebody with **Manage sign-in settings** can still switch methods on and off.

  Changing the LDAP server URL asks for the bind password again, for a connection test and for a save. A stored password is never sent to a server it was not entered for. The same password can be entered again, and a stored CA certificate is asked for too.

  An administrator can save a sign-in method again when its stored settings can no longer be read, for example after a changed encryption key. The secret has to be entered again.

- fe5dedc: Harden account linking:

  - **Connect is bound to the browser that started it.** A link intent token alone links nothing. The strategy binds it with the new `bindLinkIntent` service procedure, which checks the starting browser's signed-in session, and passes the bound `{ token, binding }` to `upsertExternalUser`. SAML keeps the binding in an HttpOnly, Secure, SameSite=None cookie between `/saml/login` and the ACS, so SAML Connect needs HTTPS. A Connect never syncs directory roles or profile fields.
  - **Link approvals respect delegation.** `decideAccountLinkRequests` and `markEmailVerified` refuse (outcome `forbidden`) a target user who holds access rules the caller does not.
  - **Admin-set passwords are retired.** They are removed, with the user's other sessions signed out, when the user gains an external sign-in: an invite link, a Connect, or roles added by directory sync. A password the user changed themselves is kept, and each removal is audited as `admin-set-password-removed`.
  - **Email addresses are unique regardless of case.** A migration renames existing case-variant duplicates (audited as `email-deduplicated`) and adds a unique index on `lower(email)`. Lookups are case-insensitive.
  - **`auth.explainAccess` hides what the caller cannot read.** It no longer names objects or attached systems the caller cannot read.

  BREAKING CHANGES:

  - `upsertExternalUser.linkIntent` is now `{ token, binding }` instead of a token string. Call `bindLinkIntent` with the request's `Cookie` header first.
  - The outcome enums of `decideAccountLinkRequests` and `markEmailVerified` gain `forbidden`.

- fe5dedc: Sign-in methods get a setup page each. Settings > Sign-in > Sign-in strategies is now a list of compact rows (icon, name, Enabled / Disabled / Not configured badge, how many accounts signed in with it, and a Set up or Edit link) instead of expandable cards with long inline forms. Each method opens `/settings/sign-in/strategy/<id>`, built on the shared connector setup kit: a collapsible "Before you start" section with the method's setup steps and the URLs to register at the identity provider (GitHub callback URL, SAML ACS and metadata URLs) with copy buttons, the method's settings in sections, a Test section and a Status switch that explains a disabled method cannot be used to sign in. Saving still refuses a change that would leave no administrator with a working sign-in method, and says so in full next to the Status switch.

  - `@checkstack/auth-common`: new `auth.testStrategy({ id, config? })` procedure returning `{ ok, message, details?, durationMs? }`. It tests a DRAFT configuration without saving it (a blank secret uses the stored one) and has the same authorization as `auth.updateStrategy` (`auth.strategies` manage, global). `auth.getStrategies` now also returns `userCount` (one grouped query), `setupUrls` and `testable` per strategy. New settings sub-route `strategyEdit`.
  - `@checkstack/backend-api`: `AuthStrategy` gains optional `test({ config })` (check a draft against the real system; resolve `ok: false` for a transport or handshake failure) and `setupUrls({ baseUrl })` (the URLs to register at the identity provider), plus the `AuthStrategyTestResult` and `AuthStrategySetupUrl` types.
  - `@checkstack/auth-ldap-backend`: the test connects, binds with the service account and runs the user search once, reporting how many entries matched (never their data). Entry point: `testLdapConfig`.
  - `@checkstack/auth-saml-backend`: the test fetches the IdP metadata URL fresh (or parses the pasted metadata, or checks the manual URL and certificate) and reports the entity ID and signing certificate expiry; an expired certificate fails. The ACS URL now comes from one shared helper used by the sign-in and the setup page. Entry point: `testSamlConfig`.
  - `@checkstack/auth-github-backend`: the test checks the client ID and secret format only and says so (GitHub cannot verify them without a sign-in). Entry point: `testGithubConfig`.
  - `@checkstack/ui`: `useConnectorSetup` / `ConnectorSetupLayout` accept `leadSections` and a `lead` slot for sections that come before the schema's (such as "Before you start").
  - `@checkstack/auth-frontend`: the old expandable `AuthStrategyCard` is removed. It was an internal component, not part of the package's public API.

- fe5dedc: Connections that open their own TLS socket now honor Settings > Outbound network > Trusted certificates. Each of them gets a per-configuration option "Trust Checkstack's certificates" (default on, also for existing configurations through a config migration): the HTTP, PostgreSQL, MySQL, Redis and gRPC health checks, LDAP sign-in (`tlsOptions.trustCheckstackCertificates`) and the SMTP notification channel. With it on the connection trusts the system roots plus the Trusted certificates, read per connection so a change applies without a restart; a failing provider falls back to the system roots. The TLS health check is intentionally excluded.

  `@checkstack/backend-api` exports `resolveOutboundCaIf` and `withTrustCheckstackCertificates`. Config versions: HTTP 3 to 4, PostgreSQL 2 to 3, MySQL 2 to 3, Redis 2 to 3, gRPC 2 to 3, LDAP 5 to 6, SMTP 1 to 2. A new guard (`scripts/outbound-tls-trust-guard.test.ts`) fails when backend code builds TLS options without the resolver.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Requests are held to a size limit that fits what they carry.

  - Every path accepts a request body of up to 5 MiB unless it declares another limit. Before, `/api` accepted 128 MiB and `/rest` up to the upload ceiling. A larger body gets `413 Payload Too Large`.
  - Plugin uploads, speech uploads and telemetry ingestion keep their higher limits. The LDAP sign-in form accepts 64 KiB, chat platform callbacks 256 KiB and Twilio webhooks 64 KiB.
  - The MCP server answers a request without a valid token before it reads the body, so that answer carries no request id.
  - `/rest` responses carry the same security headers as `/api` responses.

  BREAKING CHANGES:

  - A raw handler registered with `rpc.registerHttpHandler` accepts 5 MiB instead of 128 MiB. Pass `maxBodyBytes` for a route that takes more.

- fe5dedc: LDAP no longer reports an unreachable directory as a wrong password. SAML allows
  the identity provider's clock to differ by one minute.
- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Config fields are grouped into setup sections with help text; stored configuration is unchanged.
- fe5dedc: Count nouns are now pluralised through `countLabel` instead of a hard-coded
  plural, so the UI never prints "1 runs", "Delete 1 systems", "1 spans" or
  "1 records".

  `@checkstack/common` exports `countLabel({ count, singular, plural? })`, which
  returns "1 run" / "3 runs" (the plural defaults to the singular plus "s";
  irregular nouns such as "series" pass `plural` explicitly). Every frontend,
  common and backend surface that interpolated a count before a plural noun now
  uses it, and the delete-confirm dialogs read "Delete this system?" instead of
  "these 1 systems". A new `scripts/count-plurals.test.ts` guard fails on any
  count interpolation followed by a plural noun in a frontend or common source.

- fe5dedc: Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
- fe5dedc: Secrets are protected wherever a config schema puts them.

  SECURITY: a secret below the top level of a stored config, or behind an `.optional()` or `.default()` group, could be stored in the clear and returned by reads. In shipped plugins this affected the custom CA certificate of the LDAP sign-in method (`tlsOptions.ca`), a legacy Vault credential in the settings of the secrets platform, and the pre-migration backup of integration connections, which held whole configs with their credentials in the clear.

  One walk now encrypts, decrypts, redacts, merges and lists the secrets of every stored config, in nested objects, arrays, records, tuples, unions, intersections, pipes and every wrapper. It fails closed: a value that does not fit its schema is left out of a read and refused by a write.

  What happens on upgrade: nothing has to be entered or saved again. Values stored in the clear keep working and are encrypted in place shortly after the start (ten minutes later, so pods of the previous version keep working during a rolling upgrade). Backups of integration connections are encrypted at the start and deleted with their connection.

  An array item keeps its secret when it has the same `id` or is unchanged. Otherwise the save asks for the value again instead of guessing: one item's secret is never attached to another. Switching a sign-in type or another variant asks again, too.

  BREAKING CHANGES:

  - `@checkstack/common`: `secretFieldNames` is removed. Use `topLevelSecretFields({ schema, label })`, which refuses a nested secret, or `secretSchemaPaths(schema)`.
  - `@checkstack/backend-api`: `storedSecretFieldsOf` returns dotted paths (`auth.password`, `hooks.0.token`), not only top-level names. `ConfigService.set` takes `complete: true` to store data as given; without it an unclear secret throws a `SecretReentryError`. `ConfigService` implementations (test doubles) should use `createMemoryConfig` from `@checkstack/test-utils-backend`.
  - `@checkstack/secrets-backend`: `mergeSecretFields` and `listPopulatedSecretKeys` are removed. Use `mergeConfigSecrets` and `storedSecretFieldsOf` from `@checkstack/backend-api`.
  - `@checkstack/auth-backend-api`: `mergeStoredSecrets` is removed. Use `mergeConfigSecrets({ schema, incoming, stored })` from `@checkstack/backend-api`.

- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

  Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.

- fe5dedc: The LDAP sign-in uses the same LDAP client version (`ldapts` 9.3.6) as the LDAP health check. A malformed answer of the directory now fails the sign-in with an error.
- fe5dedc: The LDAP sign-in accepts a form only from the Checkstack login page; a request sent by a page of another website is refused. Custom sign-in plugins get the same check: `isForeignSignInRequest` of `@checkstack/auth-backend-api`.
- fe5dedc: Let the owner of an existing account approve a link request themselves with a code.

  When a new LDAP, SAML or GitHub sign-in matches an existing user's email, the "Waiting for approval" page offers "Send me a code". It does so only if that account has a confirmed channel: a verified email that is not a placeholder, or a linked chat account. The code is never sent to an address the identity provider asserted.

  Entering the code in the same browser:

  - connects the sign-in;
  - signs the user in;
  - marks the request approved by `owner`;
  - writes a `link-request-approved-by-owner` identity audit event.

  The browser is identified by the HttpOnly `checkstack_link_flow` cookie, which lasts 30 minutes. Codes come from the platform verification service (purpose `auth.link-identity`): they last 10 minutes and get the service's attempt lock and request limits.

  Every code message offers "This wasn't me" (`/auth/link-requests/:requestId/not-me`). It denies the request, voids the code and records a `link-request-reported-not-me` audit event. Without a confirmed channel, the request waits for an administrator as before.

  Also added:

  - Anonymous procedures `getPendingLinkByCode`, `sendLinkCode` and `confirmLinkCode`, identified only by the flow cookie.
  - `getMyLinkRequest` and `reportLinkRequestNotMe`, open only to the user the request targets.
  - Table `auth_account_link_flows`, which stores only hashed tokens.
  - Extension point `linkCodeChannelExtensionPoint` in `@checkstack/auth-backend`, through which notification channels are contributed.
  - `linkPendingResponse`, for auth strategies.

  BREAKING CHANGES:

  - `upsertExternalUser` (service) now returns a union on `outcome`:
    - `{ outcome: "signed-in", userId, created, linked }`, or
    - `{ outcome: "link-pending", linkFlowToken }`.
  - A pending link request no longer throws `FORBIDDEN`. Answer it with `linkPendingResponse({ linkFlowToken, baseUrl })` from `@checkstack/auth-backend`, and do not create a session.
  - A denied request still fails with `FORBIDDEN`.

- fe5dedc: Messages, lists, exports, automation templates and assistant answers no longer show a record's id when its name cannot be read; they say "Unknown system" (user, team, stream and so on) instead.
- fe5dedc: Server addresses of connections, channels and the Vault store are marked as
  destinations, so changing one asks for the saved secret again. A refused Vault
  save now says this at the credential field.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Migrate to the one-phase init, scoped extension-point handles and `implementContract`. Registered ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: Migrate scheduled jobs, queue workers, user cleanup, cross-plugin clients, not-found errors and signal scope to the new plugin helpers. Persisted queue, group, job and signal ids are unchanged.
- fe5dedc: Admin screens say what things are, not how they are stored.

  - The Plugins and About pages list features by their readable title, with package names and versions behind a disclosure. A new test fails if a package name or "monorepo" shows outside it.
  - Secret detail validates the name before any request and shows "not found" for an invalid one. Secrets, backend setup and the phone layout use plain words.
  - The offline bundle dedupes artifacts, shows the owning feature, a readable size and a title for every row.
  - MCP settings, sessions, users, roles, teams, applications and sign-in copy are plain language. The sessions list is capped, people cannot be given the Applications role, and AI agent setup explains itself when MCP is off.
  - GitOps provenance shows entity titles and kinds (new nullable `entityTitle` column, backfilled on the next sync) and plain deletion-policy labels.
  - The command palette uses each page's own icon, hides repeated context and hides keyboard hints on touch screens.
  - Password fields get a show/hide toggle. Appearance motion and settings section links behave consistently.

- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: A failed LDAP or SAML sign-in no longer shows connection or library errors, which could name internal hosts. The person reads the reason when there is one to know, such as "Registration is disabled", otherwise a plain sentence; the details are in the server log.

  Plugin authors: use `signInErrorMessage({ error, fallback })` with `redirectToAuthError`. The reason of a refusal by the API reaches the person, everything else becomes the fallback.

- fe5dedc: Versioned migrations are a typed chain: `migrationChain<V1>().step(...)` passes each step the previous step's output, and `Versioned`, `defineSettings`, auth strategies and aggregated results require the chain to end in the schema's input shape, so a migration producing the wrong shape no longer compiles. A chain can declare real version-1 `examples`; a repo test migrates and validates every registered definition's examples. Stored data and migration behaviour are unchanged.

  BREAKING CHANGES:

  - `migrations` on `Versioned`, `defineSettings`, `AuthStrategy` and `VersionedAggregated` takes a `MigrationChain` built with `migrationChain<V1>().step(...)` instead of an array of `Migration`s.
  - `MigrationBuilder` is removed. Use `migrationChain`.
  - `Versioned.migrations` returns the erased `MigrationStep[]`; use `migrateRecord` to run them.

- fe5dedc: Sign-in methods describe themselves in one plain sentence, and their settings use everyday words.
- fe5dedc: SAML sign-in answers at its documented addresses again (`/api/auth-saml/saml/login`, `/saml/acs` and `/saml/metadata`). They were registered without a slash and could not be reached. The platform now adds a missing slash itself.

  A sign-in method nobody has set up yet answers as turned off instead of with a technical message, and the SAML metadata can be downloaded before the identity provider is entered.

- fe5dedc: A sign-in method itself decides whether it is set up, like a notification channel does. A strategy can declare `isConfigured({ config })`, and `auth.getStrategies` returns the answer as `configured`. The list of sign-in methods no longer guesses from the filled-in fields: LDAP with only its example server, SAML without an identity provider and GitHub without its app count as "Not set up", even when they are switched on.

  Refused LDAP sign-ins now say "Username or password is not right." and the setup and sign-up refusals of the server say what to do next.

- fe5dedc: Forms and editors say what they need and leave your data alone.

  - After a failed save every empty field says what to enter or choose, and the save bar names the first one and goes there. Before that nothing is red.
  - Opening a record no longer shows it as changed, and nothing is written until you save. This also covers records that were saved before a setting existed.
  - A field that may stay empty shows "Optional" after its label, once, in the same way everywhere.
  - Sign-in, registration, password and profile forms report a missing or wrong value in red text under the field, not in the browser's own message.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/auth-backend-api@1.0.0

## 0.3.3

### Patch Changes

- Updated dependencies [664bcd2]
- Updated dependencies [8b8bc53]
  - @checkstack/auth-common@0.21.0
  - @checkstack/backend-api@0.38.0
  - @checkstack/auth-backend@0.16.2

## 0.3.2

### Patch Changes

- Updated dependencies [4df3788]
  - @checkstack/auth-common@0.20.0
  - @checkstack/backend-api@0.37.1
  - @checkstack/auth-backend@0.16.1

## 0.3.1

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [49cf0c7]
- Updated dependencies [4a4dce4]
- Updated dependencies [9a881b7]
  - @checkstack/auth-common@0.19.0
  - @checkstack/auth-backend@0.16.0
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0

## 0.3.0

### Minor Changes

- b946952: Harden authentication. Existing logins, strategy configs and integrations keep working; no action is required.

  - **Account linking by email (LDAP / SAML)**: new per-strategy setting `linkExistingAccountsByEmail`. An LDAP/SAML login is linked to an existing user with the same email only when it is enabled; otherwise the login is refused with a clear message. Configs saved before this release are migrated to `true` (unchanged behavior); new configs default to `false`. A user who already has an account for the strategy (or the exact directory identity) always logs in. Linked identities are now recorded as account rows. `upsertExternalUser` accepts the new optional `linkExistingAccountsByEmail` input (omitted = `true`).
  - **Strategy enable toggle enforced**: `getOwnStrategyConfig` now also returns `enabled`; LDAP login and SAML login / ACS refuse to create sessions while the strategy is disabled.
  - **LDAP**: usernames are RFC 4515-escaped in the search filter (every `{0}` is replaced), non-string credentials are rejected, "unknown user" and "wrong password" share one message, and failed attempts are throttled per username (30 per 15 minutes) via a shared Postgres counter (new `checkLoginThrottle` / `recordLoginFailure` service procedures).
  - **SAML**: accepted assertions are recorded in a new shared `consumed_one_time_id` table until `NotOnOrAfter` and replays are rejected (new `consumeOneTimeId` service procedure; `InResponseTo` is still not enforced, so IdP-initiated SSO keeps working). IdP metadata fetched from a URL is cached for one hour in the platform cache and fetched with a 10 second timeout.
  - **Delegated administration**: `updateUserRoles`, `createRole`, `updateRole`, `updateApplication` and `regenerateApplicationSecret` require a non-`*` caller to hold every access rule being granted (or held by the application being modified), and a non-`*` caller can no longer remove the admin role from an administrator. `*` administrators are unaffected.
  - **Multi-pod auth reload**: changing strategies, the registration toggle or MCP/OAuth settings now rebuilds better-auth on every replica (broadcast hook, plus a one-minute settings check as a safety net). The user-create hook reads the registration setting live.
  - **Onboarding**: self-service sign-up (email or social) is refused until onboarding created the first administrator.
  - **Client IP**: new opt-in `CHECKSTACK_TRUSTED_PROXY_HOPS` env var derives the client IP from the right side of `X-Forwarded-For` for better-auth's limiter, the DCR limiter and session IPs. Unset keeps the previous behavior.
  - Profile email changes reset `emailVerified`; password resets revoke all of the user's sessions; the internal trusted-login bridge compares its secret in constant time.
  - `createSession` and `findUserByEmail` are restricted to `auth-*` service callers, `getUserById` to `auth-*`, `catalog`, `incident` and `maintenance`.
  - `resolveResourceNames` only resolves names for resources granted to a team the caller belongs to (global `teams.read` holders resolve everything).
  - New migration `0012` adds the `consumed_one_time_id` table.

### Patch Changes

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

- Updated dependencies [b946952]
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
  - @checkstack/auth-common@0.18.0
  - @checkstack/auth-backend@0.15.0
  - @checkstack/common@0.24.1

## 0.2.32

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/auth-backend@0.14.4
  - @checkstack/backend-api@0.35.4

## 0.2.31

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/auth-backend@0.14.3
  - @checkstack/backend-api@0.35.3

## 0.2.30

### Patch Changes

- c972254: Upgrade Better Auth to 1.7.1, adopt the OAuth Provider MCP plugin, and enforce
  shared PostgreSQL rate limits atomically. Preserve legacy OAuth tables during
  the schema migration so existing clients can be re-registered safely.
- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/auth-backend@0.14.2
  - @checkstack/backend-api@0.35.2
  - @checkstack/auth-common@0.17.1

## 0.2.29

### Patch Changes

- @checkstack/backend-api@0.35.1
- @checkstack/auth-backend@0.14.1

## 0.2.28

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/auth-common@0.17.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/auth-backend@0.14.0

## 0.2.27

### Patch Changes

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/auth-backend@0.13.0
  - @checkstack/auth-common@0.16.0
  - @checkstack/backend-api@0.34.1

## 0.2.26

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/auth-common@0.15.0
  - @checkstack/auth-backend@0.12.0
  - @checkstack/backend-api@0.34.0
  - @checkstack/common@0.23.0

## 0.2.25

### Patch Changes

- Updated dependencies [d00e099]
  - @checkstack/backend-api@0.33.0
  - @checkstack/auth-backend@0.11.2
  - @checkstack/auth-common@0.14.0
  - @checkstack/common@0.22.0

## 0.2.24

### Patch Changes

- @checkstack/backend-api@0.32.1
- @checkstack/auth-backend@0.11.1

## 0.2.23

### Patch Changes

- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/auth-common@0.14.0
  - @checkstack/auth-backend@0.11.0

## 0.2.22

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/auth-backend@0.10.1
  - @checkstack/backend-api@0.31.1

## 0.2.21

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/backend-api@0.31.0
  - @checkstack/auth-common@0.13.0
  - @checkstack/auth-backend@0.10.0

## 0.2.20

### Patch Changes

- Updated dependencies [390d9cf]
  - @checkstack/backend-api@0.30.0
  - @checkstack/auth-backend@0.9.5

## 0.2.19

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1
  - @checkstack/auth-backend@0.9.4
  - @checkstack/auth-common@0.12.2

## 0.2.18

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/common@0.20.0
  - @checkstack/auth-backend@0.9.3
  - @checkstack/auth-common@0.12.1

## 0.2.17

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0
  - @checkstack/auth-backend@0.9.2

## 0.2.16

### Patch Changes

- @checkstack/backend-api@0.27.1
- @checkstack/auth-backend@0.9.1

## 0.2.15

### Patch Changes

- Updated dependencies [0d912a3]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [0d912a3]
  - @checkstack/auth-backend@0.9.0
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/auth-common@0.12.0

## 0.2.14

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/auth-backend@0.8.2
  - @checkstack/auth-common@0.11.2
  - @checkstack/backend-api@0.26.1

## 0.2.13

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/auth-common@0.11.1
  - @checkstack/auth-backend@0.8.1
  - @checkstack/common@0.17.0

## 0.2.12

### Patch Changes

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/auth-backend@0.8.0
  - @checkstack/backend-api@0.25.0
  - @checkstack/common@0.17.0
  - @checkstack/auth-common@0.11.0

## 0.2.11

### Patch Changes

- Updated dependencies [2ec8f64]
  - @checkstack/auth-backend@0.7.2
  - @checkstack/backend-api@0.24.1

## 0.2.10

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/auth-backend@0.7.1

## 0.2.9

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/auth-backend@0.7.0
  - @checkstack/auth-common@0.10.0
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0

## 0.2.8

### Patch Changes

- Updated dependencies [6005271]
- Updated dependencies [4134ed9]
  - @checkstack/backend-api@0.22.0
  - @checkstack/auth-backend@0.6.1
  - @checkstack/auth-common@0.9.1

## 0.2.7

### Patch Changes

- Updated dependencies [ebef442]
  - @checkstack/auth-backend@0.6.0
  - @checkstack/auth-common@0.9.0
  - @checkstack/backend-api@0.21.7

## 0.2.6

### Patch Changes

- @checkstack/backend-api@0.21.6
- @checkstack/auth-backend@0.5.6

## 0.2.5

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/auth-backend@0.5.5
  - @checkstack/auth-common@0.8.3
  - @checkstack/common@0.15.0

## 0.2.4

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/auth-backend@0.5.4

## 0.2.3

### Patch Changes

- @checkstack/auth-backend@0.5.3
- @checkstack/auth-common@0.8.2
- @checkstack/backend-api@0.21.3
- @checkstack/common@0.14.1

## 0.2.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/auth-backend@0.5.2
  - @checkstack/auth-common@0.8.2
  - @checkstack/backend-api@0.21.2

## 0.2.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/auth-backend@0.5.1
  - @checkstack/auth-common@0.8.1

## 0.2.0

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
  - @checkstack/auth-backend@0.5.0
  - @checkstack/auth-common@0.8.0
  - @checkstack/backend-api@0.21.0
  - @checkstack/common@0.13.0

## 0.1.34

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0
  - @checkstack/auth-backend@0.4.33

## 0.1.33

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
  - @checkstack/auth-backend@0.4.32

## 0.1.32

### Patch Changes

- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/auth-backend@0.4.31
  - @checkstack/auth-common@0.7.2

## 0.1.31

### Patch Changes

- @checkstack/backend-api@0.17.1
- @checkstack/auth-backend@0.4.30

## 0.1.30

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/auth-backend@0.4.29
  - @checkstack/auth-common@0.7.1

## 0.1.29

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/auth-backend@0.4.28

## 0.1.28

### Patch Changes

- Updated dependencies [1909a61]
- Updated dependencies [b33fb4d]
  - @checkstack/backend-api@0.15.3
  - @checkstack/auth-backend@0.4.27

## 0.1.27

### Patch Changes

- Updated dependencies [9016526]
- Updated dependencies [080627f]
  - @checkstack/common@0.10.0
  - @checkstack/auth-common@0.7.0
  - @checkstack/auth-backend@0.4.26
  - @checkstack/backend-api@0.15.2

## 0.1.26

### Patch Changes

- Updated dependencies [42abfff]
  - @checkstack/common@0.9.0
  - @checkstack/auth-backend@0.4.25
  - @checkstack/auth-common@0.6.6
  - @checkstack/backend-api@0.15.1

## 0.1.25

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/auth-common@0.6.5
  - @checkstack/backend-api@0.15.0
  - @checkstack/common@0.8.0
  - @checkstack/auth-backend@0.4.24

## 0.1.24

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/auth-backend@0.4.23
  - @checkstack/auth-common@0.6.4
  - @checkstack/common@0.7.0

## 0.1.23

### Patch Changes

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/backend-api@0.14.0
  - @checkstack/auth-backend@0.4.22
  - @checkstack/auth-common@0.6.4

## 0.1.22

### Patch Changes

- @checkstack/backend-api@0.13.1
- @checkstack/auth-backend@0.4.21

## 0.1.21

### Patch Changes

- 8d1ef12: ## Downstream consumer bumps for the anomaly detection + cache system rollout

  Packages on this branch were updated as part of the anomaly detection feature (schema annotations on result fields, plugin metadata for the modular cache system) but were not listed in the upstream changesets.

  - **`@checkstack/healthcheck-common`** (minor) — new RPC contract additions and schema changes supporting per-field anomaly metadata.
  - **`@checkstack/cache-memory-common`** (minor) — new package providing access rules + plugin metadata for the in-memory cache backend.
  - **healthcheck plugins** (patch) — adopt the new `x-anomaly-*` schema annotations on their result fields so anomaly detection works automatically against their checks. No public API changes.
  - **integration / notification / auth / queue / collector plugins** (patch) — minor internal updates as consumers of upstream API changes (cache plugin registry, schema additions). No public API changes.

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/backend-api@0.13.0
  - @checkstack/auth-backend@0.4.20
  - @checkstack/auth-common@0.6.3

## 0.1.20

### Patch Changes

- 889dd8c: Fix session loss for LDAP and SAML authentication strategies

  The auth bridge was joining multiple `Set-Cookie` headers into a single comma-separated string, which corrupted cookie attributes. This caused the `session_token` cookie to inherit the 5-minute `maxAge` from the `session_data` cache cookie instead of the intended 7-day expiry. After the cookie expired from the browser, `get-session` returned `null` and all API calls failed with 401.

  Changed the `createSession` RPC contract to return `setCookies: string[]` (array) instead of `setCookie: string`, and updated LDAP/SAML consumers to use `Headers.append("Set-Cookie", ...)` to set each cookie as a separate header.

- Updated dependencies [889dd8c]
  - @checkstack/auth-common@0.6.2
  - @checkstack/auth-backend@0.4.19

## 0.1.19

### Patch Changes

- Updated dependencies [26d8bae]
  - @checkstack/backend-api@0.12.0
  - @checkstack/auth-backend@0.4.18

## 0.1.18

### Patch Changes

- d1a2796: Enforce stricter code quality standards and eliminate AI slop anti-patterns.

  **New utility**

  - `extractErrorMessage(error, fallback?)` in `@checkstack/common` for consistent error extraction

  **ESLint rules**

  - `react-hooks/rules-of-hooks` and `exhaustive-deps` for hook correctness
  - `no-console` in frontend packages — forces `toast` over silent `console.error`
  - `no-restricted-syntax` banning `instanceof Error` — forces `extractErrorMessage`
  - Custom `no-eslint-disable-any` rule preventing `@typescript-eslint/no-explicit-any` circumvention

  **Refactoring**

  - Replace 141 `instanceof Error` boilerplate patterns across the codebase
  - Replace swallowed `console.error` with user-visible `toast.error()` feedback
  - Remove 15 redundant `as` type casts in IntegrationsPage and ProviderConnectionsPage
  - Consolidate 3 identical callback handlers into `handleDialogClose`
  - Fix conditional React hook call in `FormField.tsx`
  - Fix unstable useMemo deps in `Dashboard.tsx`
  - Replace `useEffect`→`setState` with derived `useMemo` in `RegisterPage.tsx`
  - Rewrite `keystore.test.ts` with typed `DrizzleMockChain` (eliminating 7 `any` suppressions)
  - Delete obvious comments in `encryption.ts` and Teams `provider.ts`

- Updated dependencies [d1a2796]
  - @checkstack/common@0.6.5
  - @checkstack/backend-api@0.11.1
  - @checkstack/auth-backend@0.4.17
  - @checkstack/auth-common@0.6.1

## 0.1.17

### Patch Changes

- Updated dependencies [54a5f80]
  - @checkstack/backend-api@0.11.0
  - @checkstack/auth-backend@0.4.16

## 0.1.16

### Patch Changes

- @checkstack/backend-api@0.10.1
- @checkstack/auth-backend@0.4.15

## 0.1.15

### Patch Changes

- Updated dependencies [23c80bc]
  - @checkstack/backend-api@0.10.0
  - @checkstack/auth-backend@0.4.14

## 0.1.14

### Patch Changes

- Updated dependencies [e01945b]
  - @checkstack/auth-backend@0.4.13

## 0.1.13

### Patch Changes

- 95aa716: Fix LDAP CA certificate input: The custom CA certificate field was rendered as a single-line password input, which stripped newlines from PEM certificates and caused TLS connection failures ("Failed to connect"). The field now renders as a multi-line secret textarea that properly preserves PEM format while still encrypting the value in storage.

## 0.1.12

### Patch Changes

- c0c0ed2: Introduce generic "Login Flows" to allow authentication strategies to define their own interaction patterns (form, redirect, or oauth) during registration. This fixes an issue where LDAP login attempts were incorrectly routed through the standard social login flow by instead providing a dedicated credential collection form for LDAP.
- c0c0ed2: Fix LDAP group-to-role mapping not assigning roles on login. The LDAP search now explicitly requests the `memberOf` operational attribute, which is not returned by default. Also fixes array flattening that discarded multi-valued group memberships, and adds case-insensitive DN comparison for group matching. The test LDAP environment now uses `groupOfUniqueNames` to enable the memberOf overlay. Additionally, the DynamicForm validation no longer blocks saving when optional array fields (like group mappings) are empty.
- c0c0ed2: Refactor manual session creation to use a secure, bridged oRPC endpoint. This ensures that custom authentication strategies (LDAP, SAML) leverage Better-Auth's native session establishment utilities, including cryptographic signing and reliable cookie attribute management.
- Updated dependencies [c0c0ed2]
- Updated dependencies [c0c0ed2]
  - @checkstack/backend-api@0.9.0
  - @checkstack/auth-common@0.6.0
  - @checkstack/auth-backend@0.4.12

## 0.1.11

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- b839ccb: Security: Hardened production Docker image by upgrading Alpine system libraries, migrating to Drizzle beta (v1.0.0-beta.21), and implementing aggressive binary pruning to eliminate vulnerable build-time tools (esbuild/drizzle-kit).
- Updated dependencies [67158e2]
- Updated dependencies [b839ccb]
  - @checkstack/auth-backend@0.4.11
  - @checkstack/auth-common@0.5.7
  - @checkstack/backend-api@0.8.2
  - @checkstack/common@0.6.4

## 0.1.10

### Patch Changes

- Updated dependencies [eb353a4]
  - @checkstack/auth-backend@0.4.10

## 0.1.9

### Patch Changes

- Updated dependencies [0ebbe56]
  - @checkstack/auth-backend@0.4.9
  - @checkstack/auth-common@0.5.6
  - @checkstack/backend-api@0.8.1
  - @checkstack/common@0.6.3

## 0.1.8

### Patch Changes

- Updated dependencies [869b4ab]
  - @checkstack/backend-api@0.8.0
  - @checkstack/auth-backend@0.4.8

## 0.1.7

### Patch Changes

- Updated dependencies [3dd1914]
  - @checkstack/backend-api@0.7.0
  - @checkstack/auth-backend@0.4.7

## 0.1.6

### Patch Changes

- Updated dependencies [f676e11]
- Updated dependencies [48c2080]
  - @checkstack/common@0.6.2
  - @checkstack/backend-api@0.6.0
  - @checkstack/auth-backend@0.4.6
  - @checkstack/auth-common@0.5.5

## 0.1.5

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/auth-backend@0.4.5
  - @checkstack/auth-common@0.5.4
  - @checkstack/backend-api@0.5.2
  - @checkstack/common@0.6.1

## 0.1.4

### Patch Changes

- Updated dependencies [db1f56f]
  - @checkstack/common@0.6.0
  - @checkstack/auth-backend@0.4.4
  - @checkstack/auth-common@0.5.3
  - @checkstack/backend-api@0.5.1

## 0.1.3

### Patch Changes

- Updated dependencies [66a3963]
- Updated dependencies [66a3963]
  - @checkstack/auth-backend@0.4.3
  - @checkstack/backend-api@0.5.0

## 0.1.2

### Patch Changes

- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
  - @checkstack/auth-common@0.5.2
  - @checkstack/backend-api@0.4.1
  - @checkstack/common@0.5.0
  - @checkstack/auth-backend@0.4.2

## 0.1.1

### Patch Changes

- Updated dependencies [83557c7]
- Updated dependencies [83557c7]
  - @checkstack/backend-api@0.4.0
  - @checkstack/common@0.4.0
  - @checkstack/auth-backend@0.4.1
  - @checkstack/auth-common@0.5.1

## 0.1.0

### Minor Changes

- d94121b: Add group-to-role mapping for SAML and LDAP authentication

  **Features:**

  - SAML and LDAP users can now be automatically assigned Checkstack roles based on their directory group memberships
  - Configure group mappings in the authentication strategy settings with dynamic role dropdowns
  - Managed role sync: roles configured in mappings are fully synchronized (added when user gains group, removed when user leaves group)
  - Unmanaged roles (manually assigned, not in any mapping) are preserved during sync
  - Optional default role for all users from a directory

  **Bug Fix:**

  - Fixed `x-options-resolver` not working for fields inside arrays with `.default([])` in DynamicForm schemas

### Patch Changes

- Updated dependencies [d94121b]
  - @checkstack/backend-api@0.3.3
  - @checkstack/auth-backend@0.4.0
  - @checkstack/auth-common@0.5.0

## 0.0.8

### Patch Changes

- Updated dependencies [993d81a]
- Updated dependencies [df6ac7b]
  - @checkstack/auth-backend@0.3.0
  - @checkstack/auth-common@0.4.0

## 0.0.7

### Patch Changes

- Updated dependencies [7a23261]
  - @checkstack/common@0.3.0
  - @checkstack/backend-api@0.3.2
  - @checkstack/auth-common@0.3.0
  - @checkstack/auth-backend@0.2.2

## 0.0.6

### Patch Changes

- @checkstack/backend-api@0.3.1
- @checkstack/auth-backend@0.2.1

## 0.0.5

### Patch Changes

- Updated dependencies [9faec1f]
- Updated dependencies [827b286]
- Updated dependencies [95eeec7]
- Updated dependencies [f533141]
- Updated dependencies [aa4a8ab]
  - @checkstack/auth-backend@0.2.0
  - @checkstack/auth-common@0.2.0
  - @checkstack/backend-api@0.3.0
  - @checkstack/common@0.2.0

## 0.0.4

### Patch Changes

- Updated dependencies [97c5a6b]
- Updated dependencies [8e43507]
  - @checkstack/backend-api@0.2.0
  - @checkstack/auth-backend@0.1.0
  - @checkstack/auth-common@0.1.0
  - @checkstack/common@0.1.0

## 0.0.3

### Patch Changes

- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
  - @checkstack/auth-backend@0.0.3
  - @checkstack/backend-api@0.1.0
  - @checkstack/common@0.0.3
  - @checkstack/auth-common@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/auth-backend@0.0.2
  - @checkstack/auth-common@0.0.2
  - @checkstack/backend-api@0.0.2
  - @checkstack/common@0.0.2

## 0.0.4

### Patch Changes

- a65e002: Add compile-time type safety for Lucide icon names

  - Add `LucideIconName` type and `lucideIconSchema` Zod schema to `@checkstack/common`
  - Update backend interfaces (`AuthStrategy`, `NotificationStrategy`, `IntegrationProvider`, `CommandDefinition`) to use `LucideIconName`
  - Update RPC contracts to use `lucideIconSchema` for proper type inference across RPC boundaries
  - Simplify `SocialProviderButton` to use `DynamicIcon` directly (removes 30+ lines of pascalCase conversion)
  - Replace static `iconMap` in `SearchDialog` with `DynamicIcon` for dynamic icon rendering
  - Add fallback handling in `DynamicIcon` when icon name isn't found
  - Fix legacy kebab-case icon names to PascalCase: `mail`→`Mail`, `send`→`Send`, `github`→`Github`, `key-round`→`KeyRound`, `network`→`Network`, `AlertCircle`→`CircleAlert`

- Updated dependencies [b4eb432]
- Updated dependencies [a65e002]
- Updated dependencies [a65e002]
  - @checkstack/backend-api@1.1.0
  - @checkstack/common@0.2.0
  - @checkstack/auth-common@0.2.1
  - @checkstack/auth-backend@1.1.0

## 0.0.3

### Patch Changes

- Updated dependencies [e26c08e]
  - @checkstack/auth-common@0.2.0
  - @checkstack/auth-backend@1.0.1

## 0.0.2

### Patch Changes

- b354ab3: # Strategy Instructions Support & Telegram Notification Plugin

  ## Strategy Instructions Interface

  Added `adminInstructions` and `userInstructions` optional fields to the `NotificationStrategy` interface. These allow strategies to export markdown-formatted setup guides that are displayed in the configuration UI:

  - **`adminInstructions`**: Shown when admins configure platform-wide strategy settings (e.g., how to create API keys)
  - **`userInstructions`**: Shown when users configure their personal settings (e.g., how to link their account)

  ### Updated Components

  - `StrategyConfigCard` now accepts an `instructions` prop and renders it before config sections
  - `StrategyCard` passes `adminInstructions` to `StrategyConfigCard`
  - `UserChannelCard` renders `userInstructions` when users need to connect

  ## New Telegram Notification Plugin

  Added `@checkstack/notification-telegram-backend` plugin for sending notifications via Telegram:

  - Uses [grammY](https://grammy.dev/) framework for Telegram Bot API integration
  - Sends messages with MarkdownV2 formatting and inline keyboard buttons for actions
  - Includes comprehensive admin instructions for bot setup via @BotFather
  - Includes user instructions for account linking

  ### Configuration

  Admins need to configure a Telegram Bot Token obtained from @BotFather.

  ### User Linking

  The strategy uses `contactResolution: { type: "custom" }` for Telegram Login Widget integration. Full frontend integration for the Login Widget is pending future work.

- Updated dependencies [ffc28f6]
- Updated dependencies [71275dd]
- Updated dependencies [ae19ff6]
- Updated dependencies [32f2535]
- Updated dependencies [b55fae6]
- Updated dependencies [b354ab3]
- Updated dependencies [8e889b4]
- Updated dependencies [81f3f85]
  - @checkstack/common@0.1.0
  - @checkstack/backend-api@1.0.0
  - @checkstack/auth-backend@1.0.0
  - @checkstack/auth-common@0.1.0
