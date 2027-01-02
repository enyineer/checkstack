# @checkstack/secrets-backend-vault

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/secrets-backend-api@1.0.1
  - @checkstack/secrets-common@1.0.1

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

- fe5dedc: The Vault backend is a `RegistryDefinition` on the new contract: declared read-only `capabilities.write: false`, an id qualified with its plugin, paginated `list`, `connection` (the form) next to a `Versioned` stored `config`, `dispose` that drops the cached session and values, and it now lives under `plugins/`. Its stored connection config is unchanged.

  BREAKING CHANGES:

  - The backend id is `secrets-backend-vault.vault` (was `vault`); the secrets platform migrates a stored choice.
  - The package moved from `core/secrets-backend-vault` to `plugins/secrets-backend-vault`; the package name is unchanged. It depends on `@checkstack/secrets-backend-api` instead of `@checkstack/secrets-backend`.

- fe5dedc: The remaining fixed-id settings pairs move to `defineSettings`: notification retention, platform registration, MCP OAuth, the health-check notification defaults, the global sandbox default, the secrets backend and Vault configs, and the active queue and cache pointers. Persisted config ids, versions and encrypted secrets are unchanged, so every stored row keeps loading (`scripts/settings-stored-rows.test.ts` loads an old-shape row for each set). Raw `ConfigService` stays only for rows addressed by a dynamic id (per strategy, user or connection).

  - `SettingsService.find(def)` and `findRedacted(def)` return `undefined` for a row that was never saved (`get` still returns the default).
  - `defineSettings` takes `readScope: "type"` for a read that team-scoped users may use while only a global rule writes; generated redacted outputs keep their defaults.
  - `toJsonSchema` and `toInputJsonSchema` live in `@checkstack/common` (still re-exported by `@checkstack/backend-api`).
  - New `SettingsForm` in `@checkstack/ui` renders a plain settings section from the definition (the notification retention and the sign-in registration sections use it).

  BREAKING CHANGES:

  - `auth.getRegistrationSchema` and `notification.getRetentionSchema` are removed; render the form from the settings schema (`SettingsForm`).
  - `auth.setRegistrationStatus`, `auth.setMcpOAuthSettings`, `notification.setRetentionSettings` and `healthcheck.setPlatformNotificationDefaults` return the saved settings instead of `{ success }` or nothing.
  - `readGlobalSandboxDefault`, `writeGlobalSandboxDefault` and `createSandboxPolicyService` take `settings` instead of `configService`; `globalSandboxDefaultConfig`, `backendConfigVersioned` and `vaultConfigVersioned` are replaced by `globalSandboxDefaultSettings`, `backendConfigSettings` and `vaultConfigSettings`; `createBackendConfigStore` and `createVaultConfigStore` take `settings`.
  - `HealthCheckService` takes a `SettingsService` as its fourth constructor argument (was `ConfigService`), and the health-check router option `configService` is now `settings`.

### Minor Changes

- fe5dedc: HashiCorp Vault works as a store for secrets.

  - `${{ secrets.NAME }}` is now read from the entry `NAME` in a folder of the KV version 2 engine. The folder (default `checkstack`) and the key that holds the value (default `value`) are new settings. Before, the names had to be added to the database by hand. Entries added that way keep working. Checkstack now also needs the right to list the folder; the connection test says how many secrets it found.
  - Changing the address, the namespace or the sign-in method asks for the credential again, for a test and for a save. This applies to every store for secrets whose settings mark those fields with `destination: true`, which `field.enum` now accepts too.
  - A new credential is used by all parts of a scaled-out installation at once. Before, the others kept the old one until a restart.
  - When Vault ends a session early, Checkstack signs in again instead of failing until the session would have ended. A session that still works is kept when Vault only refuses one entry.
  - Every request to Vault has a time limit of 10 seconds, so an unreachable Vault no longer blocks other checks for minutes.
  - The secret page shows "Not known" instead of a date when the store does not say when a secret was created or changed (`timesUnknown` in the list of secrets).

- fe5dedc: Secrets backends are a registry with their own connection forms. Each backend registers:

  - a label and a description;
  - optionally, a `config` with a zod form (credentials as `field.secret`).

  The storage settings drawer renders the chosen backend's form, and the platform packages no longer know about any concrete backend. The Vault form (address, mount, namespace, auth method, role, auth mount and credential) now lives in `secrets-backend-vault`.

  Contract changes:

  - `getBackendConfig` returns `backends` (with `configured` and `configSchema`) and, for managers, `configs` (stored values and `storedSecretFields`, never a credential).
  - `setBackendConfig` takes `{ activeBackend, config? }`, validated against the backend's form, with every issue reported on its field.
  - `testBackend` with a `config` is a dry run that tests the draft without saving it.
  - Stored backend config is unchanged.

  `@checkstack/ui` adds `prepareConfigSubmit` and `configSaveErrors` for editors that render a server-served config form.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: Config fields are grouped into setup sections with help text; stored configuration is unchanged.
- fe5dedc: Integration fixes after the extensibility contract work: saved voice provider settings (`provider.<id>`, `active-provider`) are renamed to their plugin-qualified ids on start instead of in a plugin SQL migration (a plugin migration cannot reach the platform config table, so the voice migration failed on every database), the SIP and Twilio provider configs declare their bounds and descriptions, the Vault stored config declares its option labels, the GitHub and GitLab provider types contribute from `init`, and the contract packages declare the dependencies their sources import.
- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
- fe5dedc: Server addresses of connections, channels and the Vault store are marked as
  destinations, so changing one asks for the saved secret again. A refused Vault
  save now says this at the credential field.
- fe5dedc: Answers of other servers are limited in size: 32 MiB by default in every shared
  client, with a larger limit for a Backstage catalog and package metadata. New
  `boundedFetch` and `createBoundedFetch` in `@checkstack/backend-api`.
- fe5dedc: The Jira transition step has an optional target status: an issue already in it
  counts as done, also when Jira no longer offers the transition. The Webex space
  picker says why it could not list spaces. Vault credentials up to 20,000
  characters can be saved.
- fe5dedc: Answers from other servers are read up to a size limit, so a large answer
  cannot exhaust the server's memory. The webhook action records only the start
  of an answer. New `withBoundedBody` and `readTruncatedText` helpers.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Migrate to the one-phase init, scoped extension-point handles and `implementContract`. Registered ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: Admin screens say what things are, not how they are stored.

  - The Plugins and About pages list features by their readable title, with package names and versions behind a disclosure. A new test fails if a package name or "monorepo" shows outside it.
  - Secret detail validates the name before any request and shows "not found" for an invalid one. Secrets, backend setup and the phone layout use plain words.
  - The offline bundle dedupes artifacts, shows the owning feature, a readable size and a title for every row.
  - MCP settings, sessions, users, roles, teams, applications and sign-in copy are plain language. The sessions list is capped, people cannot be given the Applications role, and AI agent setup explains itself when MCP is off.
  - GitOps provenance shows entity titles and kinds (new nullable `entityTitle` column, backfilled on the next sync) and plain deletion-policy labels.
  - The command palette uses each page's own icon, hides repeated context and hides keyboard hints on touch screens.
  - Password fields get a show/hide toggle. Appearance motion and settings section links behave consistently.

- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: Secrets speak of replacing a value instead of rotating it: "Replace value", "Replacement schedule", "Mark as replaced" and "Last replaced". The page of a secret has one main button, and everything else sits behind "...".

  "Storage backend" is now "Where secrets are kept". The local encrypted store has no connection, so nothing offers to test it or says "Not tested yet." any more.

  Deleting a secret asks the same question everywhere and lists what still uses it. When Checkstack could not find out where a secret is used, the question says so instead of "Nothing uses it".

- fe5dedc: Drop `@checkstack/*` dependencies the package never imports (evidence renderers now use `FactList` from `@checkstack/ui` instead of `@checkstack/problems-frontend`). A repo-wide guard keeps unused workspace dependencies from coming back.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/secrets-common@1.0.0
  - @checkstack/secrets-backend-api@1.0.0

## 0.1.38

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0
  - @checkstack/secrets-backend@0.3.18

## 0.1.37

### Patch Changes

- @checkstack/backend-api@0.37.1
- @checkstack/secrets-backend@0.3.17

## 0.1.36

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
  - @checkstack/secrets-common@0.5.0
  - @checkstack/secrets-backend@0.3.16

## 0.1.35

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
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/common@0.24.1
  - @checkstack/secrets-common@0.4.0
  - @checkstack/secrets-backend@0.3.15

## 0.1.34

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/secrets-backend@0.3.14

## 0.1.33

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3
  - @checkstack/secrets-backend@0.3.13

## 0.1.32

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2
  - @checkstack/secrets-backend@0.3.12

## 0.1.31

### Patch Changes

- @checkstack/backend-api@0.35.1
- @checkstack/secrets-backend@0.3.11

## 0.1.30

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/secrets-backend@0.3.10
  - @checkstack/secrets-common@0.3.4

## 0.1.29

### Patch Changes

- @checkstack/secrets-backend@0.3.9
- @checkstack/backend-api@0.34.1

## 0.1.28

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/backend-api@0.34.0
  - @checkstack/common@0.23.0
  - @checkstack/secrets-backend@0.3.8
  - @checkstack/secrets-common@0.3.3

## 0.1.27

### Patch Changes

- Updated dependencies [d00e099]
  - @checkstack/backend-api@0.33.0
  - @checkstack/common@0.22.0
  - @checkstack/secrets-backend@0.3.7
  - @checkstack/secrets-common@0.3.2

## 0.1.26

### Patch Changes

- @checkstack/backend-api@0.32.1
- @checkstack/secrets-backend@0.3.6

## 0.1.25

### Patch Changes

- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/secrets-backend@0.3.5

## 0.1.24

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/backend-api@0.31.1
  - @checkstack/secrets-backend@0.3.4

## 0.1.23

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/backend-api@0.31.0
  - @checkstack/secrets-backend@0.3.3
  - @checkstack/secrets-common@0.3.2

## 0.1.22

### Patch Changes

- Updated dependencies [390d9cf]
  - @checkstack/backend-api@0.30.0
  - @checkstack/secrets-backend@0.3.2

## 0.1.21

### Patch Changes

- Updated dependencies [c55d7c6]
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1
  - @checkstack/secrets-backend@0.3.1
  - @checkstack/secrets-common@0.3.1

## 0.1.20

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/secrets-backend@0.3.0
  - @checkstack/secrets-common@0.3.0
  - @checkstack/common@0.20.0

## 0.1.19

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0
  - @checkstack/secrets-backend@0.2.17

## 0.1.18

### Patch Changes

- @checkstack/backend-api@0.27.1
- @checkstack/secrets-backend@0.2.16

## 0.1.17

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/secrets-backend@0.2.15
  - @checkstack/secrets-common@0.2.8

## 0.1.16

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/backend-api@0.26.1
  - @checkstack/secrets-backend@0.2.14
  - @checkstack/secrets-common@0.2.7

## 0.1.15

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/secrets-common@0.2.6
  - @checkstack/common@0.17.0
  - @checkstack/secrets-backend@0.2.13

## 0.1.14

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
  - @checkstack/secrets-backend@0.2.12
  - @checkstack/backend-api@0.25.0
  - @checkstack/common@0.17.0
  - @checkstack/secrets-common@0.2.5

## 0.1.13

### Patch Changes

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1
  - @checkstack/secrets-backend@0.2.11

## 0.1.12

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/secrets-backend@0.2.10

## 0.1.11

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/secrets-backend@0.2.9
  - @checkstack/secrets-common@0.2.4

## 0.1.10

### Patch Changes

- Updated dependencies [6005271]
  - @checkstack/backend-api@0.22.0
  - @checkstack/secrets-backend@0.2.8

## 0.1.9

### Patch Changes

- @checkstack/secrets-backend@0.2.7
- @checkstack/backend-api@0.21.7

## 0.1.8

### Patch Changes

- @checkstack/backend-api@0.21.6
- @checkstack/secrets-backend@0.2.6

## 0.1.7

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/common@0.15.0
  - @checkstack/secrets-common@0.2.3
  - @checkstack/secrets-backend@0.2.5

## 0.1.6

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/secrets-backend@0.2.4

## 0.1.5

### Patch Changes

- @checkstack/backend-api@0.21.3
- @checkstack/common@0.14.1
- @checkstack/secrets-backend@0.2.3
- @checkstack/secrets-common@0.2.2

## 0.1.4

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/backend-api@0.21.2
  - @checkstack/secrets-backend@0.2.2
  - @checkstack/secrets-common@0.2.2

## 0.1.3

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/secrets-backend@0.2.1
  - @checkstack/secrets-common@0.2.1

## 0.1.2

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
  - @checkstack/secrets-backend@0.2.0
  - @checkstack/secrets-common@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0
  - @checkstack/secrets-backend@0.1.1

## 0.1.0

### Minor Changes

- 270ef29: Secrets platform Phase 4: HashiCorp Vault backend + backend selection.

  - New `@checkstack/secrets-backend-vault`: a read-through `SecretBackend`
    against Vault. Token, AppRole, and OIDC/JWT auth (session cached to the
    lease TTL, capped); KV v2 reads mapped via the backend's own
    `secret_index` table (name → path/key); read-through value cache with a
    capped TTL (rotated values re-read). `list()` returns metadata only,
    never values. Minimal typed HTTP client (no extra dependency), injectable
    fetch for testing.
  - Backend selection: the active backend is persisted via `ConfigService`
    and switchable in Settings → Secrets; switching re-routes resolution.
    New `setBackendConfig` / `testBackend` RPCs (manage-gated, status-only)
    and `getBackendConfig` now returns Vault connection metadata
    (`hasCredential`, never the credential). `SecretBackend` gains optional
    `test` / `configure` / `getConfigMeta`.
  - The Vault auth credential is stored as an `x-secret` config field
    (encrypted at rest with the AES-GCM master key, redacted on read) —
    bootstrapping it WITHOUT putting it in Vault. It is write-only over the
    API and never logged.
  - Admin UI: backend selector + Vault connection form + "Test connection".

  Satellite-direct-Vault (a satellite reading Vault itself) is deferred to a
  follow-up; core-mediated delivery already routes through the Vault backend.

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
  - @checkstack/backend-api@0.19.0
  - @checkstack/secrets-backend@0.1.0
  - @checkstack/secrets-common@0.1.0
