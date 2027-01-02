# @checkstack/auth-backend-api

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/backend-api@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: Remove a contribution in one way, and infer config types everywhere

  The platform removes what a plugin contributed when the plugin leaves, so a plugin has nothing to clean up. `authStrategyExtensionPoint` and `telemetrySourceExtensionPoint` now infer the config type from the definition, so `config` is typed inside its methods.

  BREAKING CHANGES:

  - `register` of an extension point returns nothing. The `dispose()` of health check strategies, collectors and templates, the function `deriveTap` returned, and `unregister` of public hosts, public paths and pinned artifacts are removed.
  - `SecretBackend` has no `config`: nothing ever read it. A backend describes its settings in `connection`.

- fe5dedc: A sign-in plugin describes its OAuth provider in Checkstack's own terms only. The variant that passed options straight to better-auth's built-in providers could be used by the platform's GitHub method alone, so it is now internal (`@checkstack/auth-backend-api/host`). GitHub sign-in keeps its id, its callback URL and its stored configuration.

  BREAKING CHANGES:

  - `AuthOAuthDefinition` has no `protocol: "social"` any more. Describe the provider with `{ protocol: "generic", describe }`.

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

- fe5dedc: @checkstack/auth-backend-api exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `TRUSTED_PROXY_HOPS_ENV`, `parseTrustedProxyHops`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: A link can no longer put its own words on the sign-in error page. `redirectToAuthError` sends only a fixed code in the address. The message travels in a cookie that lives for one minute, and the page shows it once.

  - Somebody who signs in with GitHub for the first time while registration is off now sees the error page instead of raw JSON.
  - Sign up, setup and every other form with a new password mark the missing password rules on the first attempt, also when another field is empty.

  BREAKING CHANGES:

  - `buildAuthErrorUrl` and `encodeAuthError` are gone from `@checkstack/auth-backend-api`. Return `redirectToAuthError({ message })` instead. If you copy it into another response, copy its `Set-Cookie` header too.

### Minor Changes

- fe5dedc: Sign-in limits count each person separately.

  - Without a reverse proxy, limits use the address the connection comes from, so people no longer share one counter and lock each other out.
  - In production, Checkstack logs a warning while `CHECKSTACK_TRUSTED_PROXY_HOPS` is not set. Set it to the number of your reverse proxies.

- fe5dedc: Deleting an application lists what runs as it first (`auth.getApplicationUsage`,
  and `applicationUsageExtensionPoint` for plugins). An automation with an outcome
  trigger whose service account was deleted records a failed run instead of doing
  nothing.
- fe5dedc: The LDAP sign-in accepts a form only from the Checkstack login page; a request sent by a page of another website is refused. Custom sign-in plugins get the same check: `isForeignSignInRequest` of `@checkstack/auth-backend-api`.
- fe5dedc: A failed LDAP or SAML sign-in no longer shows connection or library errors, which could name internal hosts. The person reads the reason when there is one to know, such as "Registration is disabled", otherwise a plain sentence; the details are in the server log.

  Plugin authors: use `signInErrorMessage({ error, fallback })` with `redirectToAuthError`. The reason of a refusal by the API reaches the person, everything else becomes the fallback.

- fe5dedc: A sign-in method itself decides whether it is set up, like a notification channel does. A strategy can declare `isConfigured({ config })`, and `auth.getStrategies` returns the answer as `configured`. The list of sign-in methods no longer guesses from the filled-in fields: LDAP with only its example server, SAML without an identity provider and GitHub without its app count as "Not set up", even when they are switched on.

  Refused LDAP sign-ins now say "Username or password is not right." and the setup and sign-up refusals of the server say what to do next.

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

- fe5dedc: A configuration saved before a limit was tightened keeps working and can be saved again. Before, a health check whose timeout was above the new 10 minute limit failed every run after the upgrade, and other over-limit settings logged "save the config to fix" on every read while the save was refused.

  - A limit applies to new values only. A run, a delivery and an automation step use the stored value; an edit is refused only for the field that was changed to something above the limit. The same holds for a manifest in a Git repository that nobody touched.
  - New in `@checkstack/common` (and re-exported by `@checkstack/backend-api`): `parseConfigUpdate`, `isUnchangedStoredValue`, and `Versioned.validateUpdate`, `validateStored` and `parseStrictUpdateAssumingV1`. `parseStoredConfig` also tolerates a stored fraction of a field that is an integer now.
  - `prepareConfigSubmit`, `useConnectorSetup` and `useSchemaFormSections` in `@checkstack/ui` take the saved config as `stored`.
  - `validateDefinition` takes an optional `automationId`, the automation being edited.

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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/auth-common@1.0.0
