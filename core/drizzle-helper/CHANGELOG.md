# @checkstack/drizzle-helper

## 1.0.0

### Major Changes

- fe5dedc: Contract baseline for the 1.0 plugin API.

  BREAKING CHANGES:

  - `RegistryDefinition` gains optional `docsUrl`, `category`, `order`, `deprecated`, `stability`, `since`, `keywords` and `capabilities`, plus `toRegistryMetaDto` and `compareRegistryEntries`. `order` is the one ordering name platform-wide.
  - New `ConnectionTestOutcome` / `connectionTestResultSchema` / `runConnectionTest` in `@checkstack/common` replace the four ad-hoc test-connection result shapes (`{success}` in integrations is now `{ok}`; `AuthStrategyTestResult` is removed).
  - New qualified-id helpers (`qualifyId`, `assertQualifiedBy`, `parseQualifiedId`, `qualifiedIdSchema`) and `qualifyIdsSql` in `@checkstack/drizzle-helper` for append-only id-qualifying migrations.
  - New `createOwnedRegistry` / `createOwnedList` in `@checkstack/backend-api`: duplicate registrations now throw naming both plugins (they used to overwrite or keep the first), and the plugin manager removes a plugin's contributions from every registry on uninstall.
  - `ConfigRegistryValidator` gains `configOf` so the AI dry run honours config migrations.
  - The `DEFINED_*` and widget brand symbols use `Symbol.for(...)`.

- fe5dedc: Everything the plugin scaffolder produces works the first time: `bun install`, `bun run dev`, `test`, `lint`, `typecheck`, `generate`, `doctor` and `pack`, for the plain plugin and every family. CI proves it with the published packages in an environment that has nothing but Bun and git.

  - `bun run dev` runs the whole platform with its pages next to your plugin, so a health check type, a notification channel or a dashboard widget shows up where a user finds it. It needs no database, no encryption key and no `@checkstack/*-backend` of your own.
  - An error on save is shown with its file and line, in the terminal and in the browser, and the next save that compiles brings everything back. Requests wait while the backend restarts.
  - The scaffold asks for the author, the license and the repository (`--author`, `--license`, `--repository`) and no longer names Checkstack. It starts at version 0.1.0 and keeps its test files out of the package. Unknown options, an invalid scope and the id of a built-in plugin are refused with a clear message, and only Bun is needed (it used to call `npm`).
  - The published scaffolder contains `.gitignore` and the test setup again. npm leaves files with these names out of a package.
  - `doctor` also finds: Checkstack's author, license or repository on your plugin, the id of a built-in plugin, a second copy of React, zod or another shared package, an update schema that fills in defaults, every procedure that deletes a team-scoped resource without `deletes` (also `remove*`, bulk and global deletes), and contributions the host would refuse. A plugin in `devDependencies` is no finding any more.
  - `checkstack-scripts plugin-build` builds the frontend of a plugin. It needs no Node.js, never downloads a package during the build, and does not use the Vite config loader that Vite 9 removes.
  - `typeInto` in `@checkstack/test-utils-frontend` fills in a controlled field so React sees it, and test principals and personas accept access rule objects.
  - `@checkstack/tracestream-frontend` and `@checkstack/voice-frontend` ship their sources.

  This concerns plugin authors only; operators have nothing to do.

  BREAKING CHANGES:

  - `@checkstack/drizzle-helper` has no `drizzle.config.ts` any more. Use `"generate": "checkstack-migrate-generate"` as the script, as the scaffold does.
  - The `build` script of a frontend is `checkstack-scripts plugin-build`. Replace `vite build --configLoader runner` with it.
  - The dev server ignores `@checkstack/*-backend` packages your plugin lists to have a host. Remove them.
  - `scaffoldStandaloneWorkspace` and the standalone mode of the scaffolding functions take `ownership`.
  - Test principals and personas throw on an access rule id that is not qualified by its plugin.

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

### Minor Changes

- fe5dedc: Single-package plugins: `checkstack.type: "plugin"` is ONE npm package whose `common`, `backend` and `frontend` parts live under `src/` and are exposed as the `./common`, `./backend` and `./frontend` entry points. The three-package form stays supported.

  - `@checkstack/common`: `installPackageMetadataSchema` accepts the `plugin` type (requires the three `exports`, rejects `checkstack.bundle`); new pure helpers (`PLUGIN_PARTS`, `backendEntryFile`, `frontendEntryFile`, `hasBackendPart`, `hasFrontendPart`).
  - `@checkstack/backend`: the loader imports a plugin's `./backend` entry point and the frontend asset route serves its built remote; one `plugins` row carries both, so no migration is needed and installed three-package plugins keep loading.
  - `@checkstack/frontend`: in-monorepo single-package plugins are discovered.
  - `@checkstack/scripts`: `doctor` audits the three parts of one package (new `layering` check), `plugin-pack` builds the frontend remote and writes one tarball to `.checkstack/pack/`, `bun run create --single`, and the single-package templates.
  - `@checkstack/dev-server`: `checkstack-dev` runs a single-package plugin with backend and frontend hot reload and co-loads its dependencies.
  - `@checkstack/drizzle-helper`: `checkstack-migrate-generate` reads `src/backend/schema.ts` of a single-package plugin.
  - `create-checkstack-plugin`: scaffolds one package by default; `--packages` scaffolds the three-package form.

### Patch Changes

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.

## 0.0.6

### Patch Changes

- 8cad340: fix(backend): quote and validate plugin schema identifiers in SQL

  Plugin schema identifiers are no longer interpolated raw into SQL. `pluginId` is
  now constrained to a safe charset (`pluginIdSchema` in `@checkstack/common`),
  `getPluginSchemaName` asserts that charset before producing a schema name, and
  the `SET LOCAL search_path` and `DROP SCHEMA` statements use `sql.identifier`
  (properly quoted and escaped) instead of string interpolation.

  This is defense in depth within an already-trusted boundary (installing a plugin
  is arbitrary code execution): no behavior changes for valid ids, but a
  malformed or hostile `pluginId` can no longer break out of a quoted identifier.

## 0.0.5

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

## 0.0.4

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.

## 0.0.3

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
