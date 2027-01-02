# create-checkstack-plugin

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
- Updated dependencies [20d9252]
  - @checkstack/scripts@1.0.1
  - @checkstack/common@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: Add the backend contract package as a scaffold kind. `bun run create --kind backend-api` scaffolds `<name>-backend-api` (an extension point, a contributor interface and a hook, depending only on `@checkstack/backend-api`, `@checkstack/common` and the plugin's `-common`), and `--with-backend-api` (also a prompt) adds it to a full plugin or a backend; the generated backend then depends on it, lists it in `checkstack.bundle` and registers its extension point from it. `create-checkstack-plugin --with-backend-api` does the same for a standalone workspace (it implies `--packages`) and wires the root tsconfig, changeset and README around it.

  `checkstack-scripts doctor` gains the `dependency-direction` check, classified by package suffix and scope so it covers plugins outside the monorepo: a `-backend-api` package depends on no `-backend` or `-frontend`, and a plugin's `-backend` or `-frontend` depends on no other plugin's `-backend` or `-frontend` (first-party platform plugins excepted). It shares one implementation with the monorepo guard (`check:dependency-direction`) and the `no-cross-domain-*-imports` ESLint rules.

- fe5dedc: The standalone plugin scaffold now lists `@checkstack/eslint-plugin` as a root dev dependency and applies `checkstack.configs.recommended` (the Porcelain visual rules) to the generated frontend package in `eslint.config.mjs`.
- fe5dedc: 1.0 sweep of the plugin-author API (foundation packages): removes every deprecated or compatibility surface, narrows the package `exports` maps, closes Storybook gaps and brings the plugin scaffold in line with the final APIs. Call sites in the in-repo frontends and backends are updated.

  BREAKING CHANGES:

  - @checkstack/frontend-api: removed `PluginRoute.title` (the page name comes from `route.ia.label` on the `RouteSpec` in `*-common`).
  - @checkstack/frontend-api: removed `PluginRoute.standalone` (use `chrome: "none"`) and the derived `AppRoute.standalone` (read `AppRoute.chrome === "none"`), plus `AppRoute.title`.
  - @checkstack/frontend-api: removed `NavGroups`, `NavGroupName` and `legacyNavGroupToIaNode`, and the runtime mapping of a leftover `nav.group` / `nav.label` / `nav.order` to an IA node. A route without `ia` is no longer placed in the sidebar (`bun run check:ia` fails); declare `ia` on the `RouteSpec`.
  - @checkstack/frontend-api: removed the `NavEntry` type alias (use `NavPresentation`) and `isScopePaused` (use `!isRelativeTimeRange({ range })` together with your explicit pause flag).
  - @checkstack/frontend-api: `package.json` now has an `exports` map (`.` and `./package.json`); deep imports of internal files are no longer resolvable.
  - @checkstack/ui: removed the `success`, `warning` and `info` variants of `Badge` (use `StatusBadge` for a status, or the `secondary` / `outline` variants for a plain label).
  - @checkstack/ui: removed the ignored `icon` prop from `PageLayout` and `PageHeader`.
  - @checkstack/ui: removed the ignored `surface` prop from `DetailCard`, `DetailCardProps` is now plain `HTMLAttributes<HTMLDivElement>`, and removed the duplicate export `detailCardSurfaceFlat` (use `detailCardSurface`).
  - @checkstack/ui: removed `manualLowPower`, `toggleManualLowPower` and `setManualLowPower` from `usePerformance()` (use `reduceMotion` / `setReduceMotion`).
  - @checkstack/ui: `chartCardChromeClass` no longer takes an options argument; call it as `chartCardChromeClass()`.
  - @checkstack/ui: removed the `surface-2` colour token, the `--surface-2` CSS variable and the `bg-surface-2` / `surface.2` Tailwind class (use `surface`, which it always equalled).
  - @checkstack/ui: the `exports` map no longer exposes `./src/*`; only `./src/fonts.css`, `./src/themes.css`, `./src/vite-monaco`, `./src/components/CodeEditor/generateTypeDefinitions`, `./code-editor`, `./tailwind-preset` and `./package.json` resolve.
  - @checkstack/backend-api: removed `RouteOptions`, `getAggregatedFields`, `isChartMeta`, `validateRouter`, `isColorSchema`, `isHiddenSchema`, `isTemplatableSchema` and `getOptionsResolverMetadata`.
  - @checkstack/backend-api: `createMockRpcContext` is no longer exported from the package root (which pulled `bun:test` into the production entry point); import it from `@checkstack/test-utils-backend`.
  - @checkstack/backend-api, @checkstack/cache-api, @checkstack/cache-utils, @checkstack/test-utils-backend: `package.json` now has an `exports` map (`.` and `./package.json`, plus `./test-utils` on backend-api); deep imports of internal files are no longer resolvable.
  - @checkstack/common: removed `ChartMetaAnomalyEnabled` (narrow against `ChartMetaAnomalyNumeric | ChartMetaAnomalyCategorical`), `ExtractOperationType`, `InferProcedureMetadata`, `isMentionHref` (use `parseMentionHref`), `assertValidPluginId` and `isStatusKind`.

  Scaffold changes (`create-checkstack-plugin` / `@checkstack/scripts`, not breaking for existing plugins): the scaffolded contract renames `getItems` to `listItems` (paginated: `limit` default 50 max 200, `offset`), declares `meta.ai` on every procedure and throws `NOT_FOUND` as an `ORPCError`; the scaffolded frontend drops `title` and the `PageLayout` `icon`. The scaffolded standalone root now pins `@checkstack/eslint-plugin` at `^1.0.0` (was `^0.1.0`).

  Also: every exported `@checkstack/ui` component now has a Storybook story (new stories for `CardHeaderRow`, `TableFooter`, `SearchShortcutHint`, `ReferencedItems`, `SystemMultiSelect` and `TemplateInput`) and every story file carries the `autodocs` tag; the backend services guide gains a complete `coreServices` reference.

- fe5dedc: Scaffold a plugin of a known kind and fix what every scaffold writes.

  - `bun run create <name> --family <id>` and `create-checkstack-plugin <name> --family <id>` start from a working example of a plugin family: `healthcheck-strategy`, `notification-channel`, `auth-strategy`, `integration-provider`, `automation-action`, `storage-backend`, `cache-backend`, `queue-backend`, `secrets-backend`, `speech-engine`, `status-widget`, `dashboard-widget` and `flow-node-type`. Each is modeled on a first-party plugin, registers through the real extension point with the current object-argument APIs, and ships a config schema, an implementation and a `bun:test` test. The plugin id gets the family prefix (`acme` becomes `notification-acme`). The interactive `bun run create` prompt lists the families.
  - The families live in ONE registry (`PLUGIN_FAMILIES` in `@checkstack/scripts/scaffold`: id, label, prefix, packages, extension point, host dependencies). The scaffold engine (`scaffoldFamily`), both CLIs, the generated `package.json` and the docs table all read it. `checkstack.family` is scaffolding input only and is never written into a manifest.
  - Every scaffolded `package.json` carries `checkstack.apiVersion`, taken from `PLUGIN_API_VERSION` of `@checkstack/common`.
  - The `common` and single-package `plugin` templates declare `zod` `^4.2.1` (they declared `^3.23.0`, a range the host never provides). A test keeps every template's `zod` range overlapping `HOST_SHARED_DEPENDENCIES.zod`.
  - `checkstack-scripts doctor` classifies a single-package plugin (`checkstack.type: "plugin"`) in its dependency-direction check: importing another plugin's `@acme/widget/backend` or `/frontend` is flagged like a `-backend` / `-frontend` dependency; a host's `-backend-api` and any `/common` stay allowed.
  - New guard: every family and both layouts are scaffolded into a throwaway workspace and typechecked with `tsgo`, tested with `bun test`, audited by doctor (zero findings) and checked to import only the public surface of the platform (declared dependencies of published packages, names present in the export snapshot).

  The scaffolder's export snapshot gained the family registry and `scaffoldFamily`.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: `doctor` (and so `pack`) finds what only an installed instance showed before: a `schema.ts` that is ahead of the migrations, a team-scoped resource that is never registered, a contract rule the host refuses, and a plugin id that belongs to a built-in plugin. The scaffolder refuses those ids too.

  - A health check strategy or collector whose methods destructure only what they use registers without a type error; `CollectorExecuteParams` types the parameter.
  - The alert types of a plugin installed at runtime are saved right away. Before, their notifications failed until the next restart.
  - A `dispose()` handle kept from before an upgrade no longer withdraws the new version's strategy or collector.

- fe5dedc: A plugin installed from npm typechecks the `@checkstack/*` sources it depends on. The `@types/*` packages those sources import (`pg`, `semver`, `sanitize-html`, `tdigest`, `handlebars`, `inquirer`, `ssh2`, `nodemailer`) are now dependencies instead of devDependencies, and `@checkstack/tsconfig` ships the `vite-env.d.ts` its frontend config references.
- fe5dedc: Compose the standalone workspace through the shared `scaffoldPluginSet` path from `@checkstack/scripts`, so the monorepo and standalone scaffolders render the same templates.
- fe5dedc: A scaffolded standalone plugin workspace now resolves `@checkstack/eslint-plugin` from the registry, like every other `@checkstack/*` dependency, instead of a hand-pinned range that could name a version that does not exist.
- fe5dedc: Update `tar` and `minimatch` to releases that fix known vulnerabilities.
- fe5dedc: The local-registry integration harness pins Verdaccio 7.1.3 and authenticates
  with a real throwaway registry user instead of a fake token, which Verdaccio 7
  rejects on every request.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/scripts@1.0.0
  - @checkstack/common@1.0.0

## 0.1.20

### Patch Changes

- @checkstack/scripts@0.7.9

## 0.1.19

### Patch Changes

- Updated dependencies [b946952]
  - @checkstack/scripts@0.7.8

## 0.1.18

### Patch Changes

- Updated dependencies [bd60aff]
  - @checkstack/scripts@0.7.7

## 0.1.17

### Patch Changes

- @checkstack/scripts@0.7.6

## 0.1.16

### Patch Changes

- Updated dependencies [56af572]
- Updated dependencies [56af572]
  - @checkstack/scripts@0.7.5

## 0.1.15

### Patch Changes

- Updated dependencies [05827f8]
  - @checkstack/scripts@0.7.4

## 0.1.14

### Patch Changes

- @checkstack/scripts@0.7.3

## 0.1.13

### Patch Changes

- @checkstack/scripts@0.7.2

## 0.1.12

### Patch Changes

- @checkstack/scripts@0.7.1

## 0.1.11

### Patch Changes

- Updated dependencies [f146fe6]
- Updated dependencies [d9f4654]
  - @checkstack/scripts@0.7.0

## 0.1.10

### Patch Changes

- @checkstack/scripts@0.6.5

## 0.1.9

### Patch Changes

- Updated dependencies [2e20792]
  - @checkstack/scripts@0.6.4

## 0.1.8

### Patch Changes

- @checkstack/scripts@0.6.3

## 0.1.7

### Patch Changes

- @checkstack/scripts@0.6.2

## 0.1.6

### Patch Changes

- Updated dependencies [56e7c75]
  - @checkstack/scripts@0.6.1

## 0.1.5

### Patch Changes

- Updated dependencies [fb705df]
  - @checkstack/scripts@0.6.0

## 0.1.4

### Patch Changes

- Updated dependencies [968c12f]
  - @checkstack/scripts@0.5.0

## 0.1.3

### Patch Changes

- @checkstack/scripts@0.4.2

## 0.1.2

### Patch Changes

- @checkstack/scripts@0.4.1

## 0.1.1

### Patch Changes

- 4c6722c: Fix `Cannot find module '@checkstack/scripts/scaffold'` when running `bun create checkstack-plugin`. The `0.1.0` release pinned `@checkstack/scripts@0.3.4`, which predates the `./scaffold` subpath export (first shipped in `0.4.0`). This release pins a version of `@checkstack/scripts` that exposes `./scaffold`. `0.1.0` has been deprecated on npm.

## 0.1.0

### Minor Changes

- 9dcc848: Add a standalone plugin scaffolder and extract a monorepo-decoupled scaffolding engine.

  A new published package `create-checkstack-plugin` bootstraps a complete, standalone Checkstack plugin workspace (a `common` contract package, a `backend` implementing it, and a `frontend` consuming it) outside the monorepo, so `bun create checkstack-plugin <dir>` / `bunx create-checkstack-plugin <dir>` produce a repo where `bun install && bun run dev` works on first boot. It generates a local Bun workspace (private root `package.json`, root tsconfig, self-contained eslint config, `.gitignore`, quickstart README, changeset config), `git init`s the result (opt out with `--no-git`), and resolves concrete published `@checkstack/*` versions via `npm view` against the registry's `latest` dist-tag (overridable with `--version-tag` / `--registry` / `CHECKSTACK_SCAFFOLD_REGISTRY`); each `@checkstack/*` dep is resolved independently (versions are 0.x and not lockstepped), while the local trio siblings stay `workspace:*`. Sensible defaults: synthetic dev auth, a single local Postgres, one `items` table with CRUD at `/api/<pluginId>/*`, and one frontend list page. `create-checkstack-plugin` declares `@checkstack/scripts` as a runtime production dependency (by design - it imports the scaffolding engine from `@checkstack/scripts`'s published `src/`).

  `@checkstack/scripts`: the plugin-scaffolding logic is extracted into a reusable `scaffold/` engine (`scaffoldPlugin`, `refreshMonorepoReferences`, `resolveTargetDir`) parameterized by a `ScaffoldMode` (`monorepo` | `standalone`) instead of reading `process.cwd()`. The `workspace:*`-to-concrete rewrite is extracted into `rewriteWorkspaceVersions` with an injectable `VersionResolver` seam (now async, `Promise<string | undefined>`) so the standalone resolver resolves each dependency from the registry concurrently; `plugin-pack` and the in-monorepo `create` command are updated and behave identically. New exports: `scaffoldStandaloneRoot`, a scope-aware `scoped` Handlebars helper + `packageScope` template field (defaults to `checkstack`), and a `./scaffold` subpath export. The scaffolded backend template emits `checkstack.bundle`. No breaking change for existing consumers; the in-monorepo `create` output is unchanged.

  This is a beta minor.

### Patch Changes

- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/scripts@0.4.0
