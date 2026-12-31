---
title: "Plugin distribution and packing"
description: "Pack and publish a plugin: package.json shape, plugin-pack and doctor, host compatibility, shared dependencies, the compat check and install channels."
---

This guide is for plugin authors: anyone publishing a Checkstack plugin that operators install through the Plugin Manager. It covers the required `package.json` shape, packing with `plugin-pack`, single package versus bundle, host and dependency compatibility, the `compat` CI check, and the channels an operator installs from.

If you only want to consume a plugin as an operator, see [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/) (**Settings > Platform > Plugins**, `/settings/plugins`).

> [!NOTE]
> Plugins inside this monorepo (`core/` and `plugins/`) are discovered from the filesystem at boot. Everything below is about plugins that ship independently through npm, a GitHub release or a tarball upload, which is the path the Plugin Manager uses. For the local dev loop (`@checkstack/dev-server`, `"dev": "checkstack-dev"`, `bun run dev`) see [Developing plugins in isolation](/checkstack/developer-guide/getting-started/plugin-development/). To scaffold a plugin that is ready to pack, see the [first plugin tutorial](/checkstack/developer-guide/getting-started/first-plugin/).

## Anatomy of an installable plugin

Every installable plugin is just an npm package whose `package.json` declares
a `checkstack` block. The platform's install pipeline validates this block
(plus a few standard fields) on every install.

### Required `package.json` fields

| Field                     | Source                | Notes                                                                                       |
|---------------------------|-----------------------|---------------------------------------------------------------------------------------------|
| `name`                    | standard              | Must be the npm package name. Scoped names (`@org/foo`) are fine.                            |
| `version`                 | standard              | A valid semver string. Used for compatibility checks.                                       |
| `description`             | standard              | One-line summary shown in the install confirmation modal.                                   |
| `author`                  | standard              | String (`"Jane <jane@example.com>"`) or object (`{ name, email?, url? }`).                  |
| `license`                 | standard              | Any SPDX identifier (or `SEE LICENSE IN ...`).                                              |
| `checkstack.type`         | Checkstack            | One of `"backend"`, `"frontend"`, `"common"` or `"plugin"` (one package with all three parts, see [Single-package plugins](#single-package-plugins)). `tooling` marks monorepo-internal libraries and is never installable. |
| `checkstack.engines`      | Checkstack            | The Checkstack host versions the plugin supports, a semver range of the platform release: `"^1.0.0"`. Required of every plugin that is not a first-party `@checkstack/*` package. See [Host compatibility](#host-compatibility-checkstackengines). |
| `checkstack.apiVersion`   | Checkstack            | The plugin API generation you built against: `1`. The host refuses a plugin built for a newer one, and `doctor` asks for it. |
| `checkstack.pluginId`     | Checkstack            | Optional in your source. The code (`pluginId` in `plugin-metadata.ts`) is the source of truth: `plugin-pack` writes it into the packed `package.json`. If you do set it, `doctor` fails when it differs from the code. |

### Optional fields

| Field                              | Notes                                                                                              |
|------------------------------------|----------------------------------------------------------------------------------------------------|
| `homepage`                         | Linked from the install confirmation modal.                                                        |
| `repository`                       | Standard `repository` form. Surfaced in the admin UI for the operator's reference.                 |
| `checkstack.bundle`                | Array of sibling package names that install/uninstall atomically with this one. Set on the **primary** package only. |
| `checkstack.usageInstructions`     | Markdown string shown in the install confirmation modal. Use it to describe required env vars, config, integrations, etc. |
| `checkstack.allowInstallScripts`   | Default `false`. When `true`, the platform runs `bun install` *without* `--ignore-scripts`. Surfaces in the security warning. Use sparingly - it's the loudest dial-up of trust requirements during install. |

A minimal valid package.json:

```json
{
  "name": "@my-org/widget-backend",
  "version": "1.2.3",
  "description": "Widget tracker for Checkstack",
  "author": "ACME Corp",
  "license": "MIT",
  "type": "module",
  "main": "src/index.ts",
  "exports": { ".": { "import": "./src/index.ts" } },
  "files": ["src", "drizzle", "!src/**/*.test.ts"],
  "checkstack": {
    "type": "backend",
    "engines": "^1.0.0",
    "apiVersion": 1
  },
  "devDependencies": {
    "@checkstack/scripts": "^0.7.9"
  },
  "scripts": {
    "pack": "checkstack-scripts plugin-pack"
  }
}
```

The `pack` script is the single supported entry point. It calls the
`checkstack-scripts` bin from the `@checkstack/scripts` dev dependency
(resolved from `node_modules/.bin`), so a committed script always runs the
pinned version, not a cache-resolved "latest". Do not call `bun pm pack`
directly: `plugin-pack` runs [`doctor`](/checkstack/developer-guide/tooling/plugin-doctor/)
before packing, so problems surface at build time instead of install time.

## Single-package plugins

A plugin does not have to be three npm packages. With `checkstack.type: "plugin"`
it is ONE package whose `common`, `backend` and `frontend` parts live under
`src/` and are exposed as three entry points. This is what
`create-checkstack-plugin` scaffolds by default.

```text
widget/
  package.json            # checkstack.type "plugin", exports ./common ./backend ./frontend
  vite.config.ts          # builds src/frontend as a Module Federation remote
  src/common/             # contract, schemas, access rules, plugin metadata
  src/backend/            # router, service, Drizzle schema
  src/frontend/           # pages and the frontend plugin
  drizzle/                # generated migrations (append-only)
```

```json
{
  "name": "@my-org/widget",
  "version": "1.2.3",
  "description": "Widget tracker for Checkstack",
  "author": "ACME Corp",
  "license": "MIT",
  "type": "module",
  "exports": {
    "./common": { "import": "./src/common/index.ts" },
    "./backend": { "import": "./src/backend/index.ts" },
    "./frontend": { "import": "./src/frontend/index.tsx" }
  },
  "files": ["src", "dist", "drizzle", "!src/**/*.test.ts", "!src/**/*.test.tsx"],
  "checkstack": { "type": "plugin", "engines": "^1.0.0", "apiVersion": 1 },
  "scripts": {
    "build": "checkstack-scripts plugin-build",
    "pack": "checkstack-scripts plugin-pack"
  }
}
```

The install-time schema (`installPackageMetadataSchema`) requires all three
`exports` entries for this type and rejects `checkstack.bundle`, because the
plugin is already one package.

How the platform treats it:

- **Backend.** The loader imports the package's `./backend` entry point. One
  `plugins` row (`type = "plugin"`) carries the backend and the frontend, so an
  installed three-package plugin keeps loading unchanged and no migration is
  needed.
- **Frontend.** The host lists the same row as a frontend remote and serves the
  built `dist/` from `/assets/plugins/<package>/@<version>/`. The remote is built from
  `src/frontend/index.tsx` (`defineFederationRemote({ entry })`).
- **Common.** `./common` is imported by both parts with a relative path
  (`../common`). Because there is no package boundary between the parts,
  `doctor` checks the import graph instead (the `layering` check): common
  imports neither sibling, and the frontend and the backend never import each
  other.

`plugin-pack` on a single package runs `doctor` on all three parts, typechecks,
lints, builds the frontend remote (`bun run build`), derives the plugin id from
the code and writes ONE tarball to `.checkstack/pack/`. It rejects `--bundle`,
and an `--out-dir` inside `src`, `dist` or `drizzle` (those ship in the
tarball).

```bash
cd packages/widget
bun run pack
# .checkstack/pack/my-org-widget-1.2.3.tgz   (upload it in the Plugin Manager)
```

The three-package form (`-common`, `-backend`, `-frontend` with a
`checkstack.bundle`) stays supported; the core plugins use it. Prefer the single
package unless the parts need separate versions or separate publishing.

## The `plugin-pack` CLI

Run it through the `pack` script (`bun run pack`), so the pinned
`@checkstack/scripts` version runs. For a one-off run in a directory that does not
have the dev dependency, use `bunx` with an explicit `@latest` so Bun does not
execute a stale cached copy:

```bash
bunx @checkstack/scripts@latest plugin-pack --help
```

```text
Usage: checkstack-scripts plugin-pack [options]

Options:
  --bundle           Pack the primary plus every sibling declared in
                     package.json#checkstack.bundle into a single outer
                     tarball with a bundle.json manifest.
  --out-dir <dir>    Output directory (default: ./dist, or .checkstack/pack
                     for a single-package plugin)
  --validate-only    Run doctor only; do not pack.
  --skip-checks      Skip the typecheck and lint scripts (for CI that ran them).
  --cwd <dir>        Run as if invoked from <dir> (default: process.cwd())
  --help, -h         Show this message.
```

### What it does (in order)

1. Runs [`doctor`](/checkstack/developer-guide/tooling/plugin-doctor/) on the
   package (and, in bundle mode, every sibling). It validates `package.json`
   against `installPackageMetadataSchema` - the same Zod schema the runtime
   install pipeline uses - checks the entry points, the plugin id, the host
   range (`checkstack.engines`) and the shared frontend dependencies, and
   audits the contract, routes and config schemas. Any finding stops the pack.
2. Runs `bun run typecheck` and `bun run lint` if those scripts exist, for
   every package of a bundle. Pass `--skip-checks` when CI already ran them.
3. Resolves any `workspace:*` dependency ranges to concrete versions read
   from sibling `package.json`s. If you publish from a workspace, **never**
   ship `workspace:*` to npm - `plugin-pack` rewrites them at pack time and
   restores your source on disk afterward, so your dev tree is unchanged.
4. Calls `bun pm pack --destination <out-dir>` to produce the tarball.
5. (Bundle mode only) Wraps the per-package tarballs in an outer
   `<name>-<version>-bundle.tgz` with a `bundle.json` manifest.

### Two output modes

**Per-package mode** (default - what you publish to npm):

```bash
cd packages/widget-backend
bun run pack
# dist/my-org-widget-backend-1.2.3.tgz
```

**Bundle mode** (what you attach to a GitHub release or upload via the
Plugin Manager UI):

```bash
cd packages/widget-backend  # the primary, the one with checkstack.bundle
bun run pack -- --bundle
# dist/my-org-widget-backend-1.2.3-bundle.tgz
```

Bundle tarballs are **never** published to npm. npm always gets the
per-package `.tgz`s individually.

## Multi-package plugins (bundles)

A "plugin" the operator installs may consist of several npm packages - the
classic example is a backend (`-backend`), a frontend (`-frontend`), and a
shared types package (`-common`). The platform installs and uninstalls
all of them atomically.

### Declaring a bundle

Pick one package as the **primary** (typically `-backend`) and add a
`checkstack.bundle` array listing the sibling package names:

```json
// my-org-widget-backend/package.json
{
  "name": "@my-org/widget-backend",
  "version": "1.2.3",
  "checkstack": {
    "type": "backend",
    "bundle": [
      "@my-org/widget-common",
      "@my-org/widget-frontend"
    ]
  }
}
```

Siblings should NOT carry `checkstack.bundle` - only the primary does.
Every sibling of one logical plugin resolves to the same plugin id from its
code, so none of them needs to declare it.

### Versioning rule

All siblings in a bundle **must share the same `version`** at pack time.
The compatibility checker resolves bundle-internal `@checkstack/*`
dependencies against the bundle's package set first, falling back to the
platform's loaded versions only when the dep isn't part of the bundle.
Mismatched sibling versions will fail the install with a clear message.

Use changesets or a release tool that bumps siblings in lockstep.

### Installing bundles via npm

For npm distribution, **publish each sibling separately** as a normal npm
package. The platform installs the primary by name; on `previewInstall`,
the runtime resolves each sibling from `checkstack.bundle` against the same
registry and pins to the primary's exact version. The Plugin Manager UI
shows the full list before the operator confirms.

```bash
# In CI, publish each sibling
cd packages/widget-common && bun publish --access public
cd packages/widget-backend && bun publish --access public
cd packages/widget-frontend && bun publish --access public
```

### Distributing bundles via GitHub release or file upload

For GitHub or direct upload, use **bundle mode** to produce a single outer
tarball that contains every sibling and a manifest:

```bash
bun run pack -- --bundle
```

The result has this layout:

```text
my-org-widget-backend-1.2.3-bundle.tgz
├── bundle.json                                 # manifest
└── packages/
    ├── my-org-widget-common-1.2.3.tgz
    ├── my-org-widget-backend-1.2.3.tgz
    └── my-org-widget-frontend-1.2.3.tgz
```

`bundle.json`:

```json
{
  "bundleVersion": 1,
  "primary": "@my-org/widget-backend",
  "packages": [
    { "name": "@my-org/widget-backend", "version": "1.2.3",
      "tarball": "packages/my-org-widget-backend-1.2.3.tgz" },
    { "name": "@my-org/widget-common", "version": "1.2.3",
      "tarball": "packages/my-org-widget-common-1.2.3.tgz" },
    { "name": "@my-org/widget-frontend", "version": "1.2.3",
      "tarball": "packages/my-org-widget-frontend-1.2.3.tgz" }
  ]
}
```

Attach this single tarball to your GitHub release; the platform unpacks
all siblings on install.

## Compatibility

Two checks decide whether the platform accepts a plugin: the host range it
declares (`checkstack.engines`) and the `@checkstack/*` dependency ranges in
its `dependencies` block. Both run when the plugin is installed and again
every time the platform boots. A third check, the shared frontend dependencies,
runs in `doctor` when you pack.

### Host compatibility (`checkstack.engines`)

A plugin declares the Checkstack releases it works with, the way a VS Code
extension declares `engines.vscode`:

```json
{
  "name": "@my-org/widget",
  "checkstack": {
    "type": "plugin",
    "engines": "^1.0.0"
  }
}
```

The range is checked against the platform release version (the version of the
GitHub release and the Docker image, shown on the About page). A pre-release
such as `1.0.0-rc.2` counts as `1.0.0`. Rules:

- **Required for installable plugins.** Every package that is not a first-party
  `@checkstack/*` package must declare `engines`; the installer refuses one
  that does not. Bundled core plugins ship with the host and are compatible
  with it by construction, so they omit the field.
- **Every package declares it.** In the three-package form each of `common`,
  `backend` and `frontend` carries the same range, because each is validated
  and loaded on its own. A single-package plugin (`checkstack.type: "plugin"`)
  declares it once. If any package of a bundle is incompatible, the whole bundle
  is refused.
- **Scaffolds set it for you.** `bun run create` and `create-checkstack-plugin`
  write `^<host major>.0.0`, derived from the host version at scaffold time. Before
  1.0 a caret pins the minor (`^0.149.0`).
- **Bound it.** `doctor` flags a range with no upper bound (`>=1.0.0`, `*`) and
  one that excludes the host release your `@checkstack/*` dependencies belong
  to.

An incompatible plugin is refused with a message naming the plugin, its range
and the host version:

```text
Plugin '@my-org/widget' supports Checkstack ^2.0.0 but this platform is 1.4.2.
Install a version of the plugin built for Checkstack 1.x, or run a Checkstack
release the plugin supports.
```

#### Ordering: the check runs before any migration

Migrations are forward-only, so a plugin that is refused after it migrated
would leave the database changed for a plugin that never loads. The check
therefore runs first:

- **Install.** `engines` is read from the fetched package manifest in the
  validate step of the install, before the artifact is stored, the `plugins`
  row is written or the install is broadcast. Migrations only run when an
  instance loads the plugin after that broadcast.
- **Boot.** `engines` is evaluated for every runtime-installed plugin from its
  stored install-time `package.json`, before anything is fetched, imported,
  registered, sorted or migrated. An incompatible plugin leaves the load set
  entirely: its migrations never run and it is never imported. A plugin that
  needs it (it consumes a service the skipped plugin provides, or a required
  client of it) is dropped from the load set too, before the migration pass, so
  nothing is migrated into a platform it cannot run on. The packages of a
  bundle are skipped together.

At boot an incompatible plugin never crashes the host. It is logged as an error
and recorded as a failed `in-process-load` event, the Plugins page shows the
reason, and its frontend remote is left out of the plugins the browser loads. A
plugin installed before `engines` existed and still without it keeps loading;
only a declared range that excludes the host stops one.

The same holds for every other failure. An installed plugin that cannot be
restored, imported, registered, migrated or initialized is left out together
with the plugins that need it, and everything else runs. Every reason has a code
that the [boot rules page](/checkstack/developer-guide/reference/boot-rules/) explains.

### Dependency ranges

The platform also reads the semver ranges in your plugin's `dependencies`
block and checks each `@checkstack/*` entry with `semver.satisfies` against the
loaded core packages.

```jsonc
{
  "dependencies": {
    "@checkstack/backend-api": "^1.0.0",  // must match what is loaded
    "@acme/widget-common": "^0.1.0", // resolved from the bundle if present
    "lodash": "^4.0.0"                     // ignored (not @checkstack/*)
  }
}
```

An installed plugin never runs on its own copy of these packages. The platform
links `@checkstack/*`, `zod`, `drizzle-orm`, `@orpc/contract` and `@orpc/server`
in the plugin's `node_modules` to the copies it runs on itself. That is what
makes a `secret()` field, a resource or an extension point defined by your plugin
visible to the platform. A package that would load another copy is refused
([CSP104](/checkstack/developer-guide/reference/boot-rules/#csp104)), so never
pack a `node_modules` folder.

If the platform has `@checkstack/backend-api@2.0.0` loaded but your plugin
declared `^1.0.0`, install fails with a `BAD_REQUEST` and the message
`"Plugin '...' requires @checkstack/backend-api@^1.0.0 but this platform
has 2.0.0."`

`workspace:*` ranges are explicitly rejected by the runtime - they're a
pack-time-only construct. The `plugin-pack` CLI resolves them
automatically.

### Shared frontend dependencies

A plugin with a frontend part runs inside the host's browser app, which shares
one copy of `react`, `react-dom`, `react-router`, `@tanstack/react-query` and
`@checkstack/frontend-api` with every plugin (Module Federation singletons). The
plugin uses the host's copy at runtime whatever it built against, so a declared
range that cannot overlap the host's breaks at runtime, not at install.
`doctor` (the `shared-deps` check) flags such a range and a `vite.config.ts` that
does not build through `defineFederationRemote`, which would bundle a second
React. The shared set is declared once in
`core/frontend-api/src/federation-shared.ts`; the scaffold's `vite.config.ts` is
`export default defineFederationRemote();`. See
[Plugin federation](/checkstack/developer-guide/frontend/plugin-federation/) and
[Frontend plugin development](/checkstack/developer-guide/frontend/plugins/#federation).

## Compatibility check in CI (`compat`)

A semver range says which versions you *claim* to support. The `compat`
command checks what your code actually *uses*: it scans every source file of
your plugin for imports from `@checkstack/*` (named, type, default,
namespace, subpath, `export ... from` and dynamic `import()`) and verifies each
imported name against the installed Checkstack packages. It is the Checkstack
counterpart of Grafana's `is-compatible`.

```bash
bun run compat
```

The scaffolded workspace root runs `checkstack-scripts compat` for this script (and `checkstack-scripts doctor` for `bun run doctor`) from its `@checkstack/scripts` dev dependency. Do not call `bunx checkstack-scripts`: `bunx` looks the name up in the registry instead of using the installed bin.

Every published `@checkstack/*` package ships an `exports-snapshot.json` at its
root: each entry point of its `exports` map (or `main`) mapped to the names it
exports and their kind (`function`, `class`, `const`, `variable`, `enum`,
`namespace`, `interface`, `type`; `const+type` when a value and a type share a
name). The snapshots are generated from the sources with the TypeScript
compiler API, so `export *` re-exports are resolved. The command reads the
snapshots of the versions installed in your `node_modules`, so it always
compares against the host version you actually resolved.

```text
Checking against installed @checkstack/* packages

@acme/widget-backend (packages/widget-backend): 14 files
  ERROR packages/widget-backend/src/index.ts:3:10  @checkstack/backend-api does not export "createFooRouter"

@acme/widget-frontend (packages/widget-frontend): 9 files
  ok: 31 imported names present

1 error(s), 0 warning(s) across 2 package(s)
```

| Finding | Severity | Meaning |
| ------- | -------- | ------- |
| `missing-export` | error | A named, default or `ns.member` import that the host no longer exports. |
| `missing-entry-point` | error | A subpath (`@checkstack/ui/code-editor`) the host no longer exposes. |
| `kind-mismatch` | warning | `ns.Name` is used as a value but the host exports only a type. |
| `no-snapshot` | warning (error with `--strict`) | The host package is not installed or predates snapshots; its imports were not checked. |

The command exits `1` on any error. It scans all packages of a single- or
three-package plugin (`workspaces`), skips your own sibling packages, ignores
`node_modules` and build output, and does not check deep imports that resolve
to plain files (wildcard subpaths, or packages without an `exports` map).

Options:

| Option | Effect |
| ------ | ------ |
| `--dir <path>` | Plugin root. Defaults to the current directory. |
| `--against <dir>` | Check against the snapshots found under a directory (a Checkstack checkout, another `node_modules` folder, or a folder of `<package>.json` snapshot files) instead of the installed ones. Use it to test your plugin against a newer or older host before upgrading. |
| `--strict` | Treat a host package without a snapshot as an error. |
| `--json` | Print the report as JSON. |

`compat` checks names, not signatures: a symbol that still exists but changed
its parameters is caught by `bun run typecheck`, which is why the CI workflow
runs both.

### CI workflow

`create-checkstack-plugin` scaffolds `.github/workflows/ci.yml` into every new
standalone plugin repo. It runs install, `doctor`, `compat`, typecheck, lint and
test on every push and pull request, plus a weekly schedule so a new Checkstack
release that breaks an unchanged plugin is noticed. Actions are pinned by commit
SHA.

```yaml
- name: Compatibility with the Checkstack host
  run: bun run compat
```

To check your plugin against an upcoming host release before bumping the
dependency ranges, install that release's packages in a scratch checkout and
point `--against` at its `node_modules`:

```bash
bun run compat --against ../checkstack-next/node_modules
```

### Maintainers: regenerating the snapshots

In the Checkstack monorepo the snapshots are generated and committed:

```bash
bun run generate:export-snapshots          # write
bun run generate:export-snapshots:check    # CI: fail on drift
```

Run the generator whenever you add, remove or rename an export of a published
package (`pr-checks` fails with the list of stale files otherwise). A package
that sets `files` in its `package.json` must list `exports-snapshot.json`.
Snapshots describe TypeScript exports; RPC contracts are covered separately by
`api-snapshots/` (see the API versioning guide).

## Installing into an instance

An operator installs a plugin from **Settings > Platform > Plugins**, or through
the `pluginmanager` API. The install runs these steps in order, and any failure
stops it before the next:

1. **Fetch.** The source's installer downloads the tarball (npm, GitHub release
   or an uploaded file; the `catalog` source is reserved and returns an explicit
   "not available yet" error) and verifies its integrity.
2. **Validate.** The package manifest is checked against
   `installPackageMetadataSchema`, the host range (`checkstack.engines`) against
   the platform release, and the `@checkstack/*` dependency ranges against the
   loaded packages. The operator sees the result, plus source, author and
   license, in the confirmation modal and types the plugin name to confirm.
3. **Load here.** The instance that handles the request puts the package on its
   disk, runs the plugin's migrations and starts it. If that fails, the install
   fails with the reason and nothing is recorded.
4. **Record.** The tarball goes to the artifact store and the `plugins` row is
   written, with the digest pinned.
5. **Load everywhere.** Every other instance notices the change, does the same and
   reports how it went. The response, the notification in the UI and the Plugins
   page say how many instances run the plugin and why any does not.

One install, upgrade or uninstall runs at a time across all instances. An instance
that was down catches up when it is back: each one compares what it runs with the
`plugins` table every 30 seconds.

Every instance repeats the host-range check when it boots. See
[Ordering: the check runs before any migration](#ordering-the-check-runs-before-any-migration)
and the [Security model](#security-model).

## Upgrading and downgrading

Installing a version of a package that is installed already upgrades it (or
downgrades it) in place. The preview says so: "Upgrade @my-org/widget from 1.0.0
to 1.1.0". There is no separate command.

1. The instance that handles the request loads the new version's files next to the
   old ones, stops the old version (`registerCleanup` runs with
   `reason: "upgrade"`) and starts the new one, with its migrations. Plugins that
   need it are restarted too.
2. If the new version does not start, the old version is started again, the
   request fails with the reason
   ([CSP714](/checkstack/developer-guide/reference/boot-rules/#csp714)) and no other
   instance is touched.
3. If it starts, the new version is recorded and every other instance follows.

An upgrade never deletes data. What it needs from you as the author:

- **Migrations are append-only, and each version's schema works with the version
  before it.** During an upgrade, instances on the old and the new version share
  the database, and after a failed one the old version runs on the migrated
  schema. Add a column in one version and drop the old one in a later version.
- **Keep the plugin id.** It names the database schema and the settings. A new
  version under another id is refused unless it lists the old id in
  `previousPluginIds`; the platform then renames the schema.
- **Clean up on `"upgrade"` as on `"uninstall"`** what lives in this process
  (timers, listeners, connections), but keep shared data and queues.

```ts
env.registerCleanup({
  name: "stop-listener",
  run: async ({ reason }) => {
    await listener.stop();
    if (reason === "uninstall") await removeExternalWebhooks();
  },
});
```

A downgrade works the same way. Migrations are never undone, so the older version
must tolerate the newer schema. The UI warns about this.

## Plugin ids belong to one package

A plugin id is the API path, the prefix of every id the plugin contributes and the
name of its database schema. An install is refused
([CSP106](/checkstack/developer-guide/reference/boot-rules/#csp106)) when a built-in
plugin or another installed package has the id. `create-checkstack-plugin` and
`doctor` check it against the built-in ids too. Prefix yours with your
organization (`acme-weather`): a later platform release may bring a built-in
plugin called `weather`. If that happens, the built-in plugin runs, the data of
yours is moved to a schema of its own, and the Plugins page says what to do
([CSP718](/checkstack/developer-guide/reference/boot-rules/#csp718)).

## Install sources

The install page lists whatever install sources the host's installer registry has registered. The built-ins are `npm`, `tarball` (upload) and `github`; a `PluginSource` is an open `{ type, ...fields }` envelope, so a new source needs no change to the contract package. List them with `pluginmanager.listInstallSources`.

A plugin contributes a source through `pluginInstallerExtensionPoint`. The id is stored as `<pluginId>.<id>`, the entry leaves with the plugin on uninstall, and a duplicate id throws naming both plugins:

```ts
import { pluginInstallerExtensionPoint } from "@checkstack/backend-api";
import { z } from "zod";

env.getExtensionPoint(pluginInstallerExtensionPoint).register({
  id: "artifactory",
  label: "Artifactory",
  description: "Install from the company artifact store.",
  input: "form",
  fields: z.object({
    repo: z.string().describe("Repository"),
    path: z.string().describe("Artifact path"),
  }),
  fetchTarball: async (source) => fetchFromArtifactory(source),
  installFromArtifact: async (input) => installTarball(input),
});
```

`input: "form"` renders `fields` as a form and submits `{ type: "<pluginId>.artifactory", repo, path }`. `input: "upload"` uploads a tarball first and submits its `artifactId`. Persisted install records keep the same JSON shape, so existing installs and reinstall are unaffected.

## Distribution channels

| Channel              | Best for                                    | Pack mode      |
|----------------------|---------------------------------------------|----------------|
| npm (public)         | Community plugins; broad discoverability     | per-package    |
| npm (private)        | Org-internal plugins behind an npm registry  | per-package    |
| GitHub release       | Plugins not published to npm; signed artifacts | `--bundle`   |
| GitHub Enterprise    | Air-gapped / private GHE deployments         | `--bundle`     |
| File upload (UI)     | Local dev; one-off testing                   | per-package or `--bundle` |

### npm

Publish per-package as you would any npm library. The platform's npm
installer hits the registry's metadata endpoint
(`<registry>/<package>/<version>`), downloads the `dist.tarball` URL, verifies
the bytes against the registry's `dist.integrity` (SHA-512 SRI) before
accepting them, and stores the bytes in Postgres. Configurable per-source via
`PluginSource.registry` so deployments behind a private registry (Verdaccio,
JFrog, GitHub Packages, …) work without env-var twiddling.

### GitHub releases

Convention: each release tag has **exactly one** `.tgz` asset (the bundle
tarball produced by `plugin-pack --bundle`). The platform fetches via the
GitHub API, downloads the asset, validates, and stores.

For repos with multiple `.tgz` assets, the install source carries an
optional `assetName` field - the Plugin Manager UI exposes this.

### GitHub Enterprise

Two additional fields on the install source:

| Source field   | Meaning                                                                        |
|----------------|--------------------------------------------------------------------------------|
| `apiBaseUrl`   | Your GHE API root, e.g. `https://github.example.com/api/v3`. Defaults to public github.com when omitted. |
| `tokenEnvVar`  | Name of the env var on the platform that holds the PAT: `GITHUB_TOKEN` (the default) or a name that starts with `GITHUB_TOKEN_`. |

A token is sent to one host only. That is `api.github.com`, unless the
operator names another one in the variable with the same name plus `_HOST`:

```env
# Public GitHub, also for private repositories
GITHUB_TOKEN=ghp_...

# GitHub Enterprise: set tokenEnvVar to GITHUB_TOKEN_GHE on the source
GITHUB_TOKEN_GHE=ghp_...
GITHUB_TOKEN_GHE_HOST=github.example.com
```

If GitHub Enterprise is the only GitHub you use, set `GITHUB_TOKEN` and
`GITHUB_TOKEN_HOST`. Write the host as it appears in `apiBaseUrl`, with its port
if it has one. A host without `https` needs the scheme: `http://github.internal`.

### File upload (Plugins page)

Operators can drag and drop a `.tgz` directly. The platform:

1. Stores the bytes in `plugin_artifacts` and returns an `artifactId`.
2. Treats it the same as a GitHub-release source - peek the package.json or
   `bundle.json`, validate, install.

Useful for local testing when you do not want to push to a registry.
The 50MB tarball cap applies to all sources.

## Recommended release workflow (GitHub Actions)

A copy-paste starting point lives at
[`plugin-release.yml`](/checkstack/examples/plugin-release.yml). The
short version:

```yaml
name: Release Plugin
on:
  push:
    tags: ["v*.*.*"]
permissions:
  contents: write   # to upload release assets
  id-token: write   # for npm provenance
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
        with: { bun-version: latest }
      - run: bun install --frozen-lockfile
      - run: bun run pack -- --bundle
      - name: Attach bundle to release
        uses: softprops/action-gh-release@v2
        with:
          files: dist/*-bundle.tgz
      # Optional: publish per-package to npm in a matrix
      # - run: cd packages/widget-backend && bun publish --access public
      #   env:
      #     NPM_CONFIG_TOKEN: ${{ secrets.NPM_TOKEN }}
```

For per-package npm publish, run `bun publish --access public` in each
sibling directory. Don't run `bun publish` on the bundle tarball - npm
won't accept it.

## CI-friendly metadata validation

Run the same checks `plugin-pack` runs first, in your own CI, without packing:

```bash
bun run pack -- --validate-only
```

It returns non-zero on any finding, with a per-check list. The scaffolded CI
workflow runs `bun run doctor` (the same checks) and `bun run compat`; the
Checkstack repository runs this validation in its own publish script
([`scripts/publish-packages.ts`](https://github.com/enyineer/checkstack/blob/main/scripts/publish-packages.ts)
is a working reference).

## Security model

Plugins run **in-process with full platform access** - same Bun event
loop, same database connection, same secrets. The platform's defenses are:

1. **Strong typed-confirmation modal** - operator types the exact plugin
   name to install. No "click OK" muscle-memory bypass.
2. **`bun install --ignore-scripts`** - postinstall scripts in the plugin
   and its transitive deps don't execute. Opt out per-plugin via
   `checkstack.allowInstallScripts: true`; this surfaces in the security
   warning so the operator sees it.
3. **Source disclosure** - the install modal shows source type
   (npm/github/tarball), the package name + version, the author, license,
   homepage, and any compatibility issues before commit.
4. **Bundle atomicity** - partial installs aren't possible; if any sibling
   fails validation, none commit.
5. **Integrity pinning (fail-closed)** - every downloaded artifact is verified
   against a source-provided digest before it is installed, and a canonical
   SHA-256 of the tarball bytes is pinned to the plugin's row and re-verified on
   every reload. See [Integrity verification](#integrity-verification) below.

The platform does **not** sandbox plugin code (process isolation, V8
contexts, etc. - see the design doc for why). Operators should only install
plugins from trusted authors. Plugin authors should make their distribution
channels easy to audit (signed tags, reproducible builds, public source).

### Integrity verification

The install pipeline verifies the bytes it downloads and pins them so later
reloads can detect tampering. This is fail-closed: a verification failure aborts
the install (or refuses to load the plugin), it never silently proceeds.

**At install time**, verification depends on the source:

- **npm** - the registry version metadata carries a Subresource Integrity (SRI)
  value `dist.integrity` of the form `sha512-<base64>`. The platform recomputes
  the SHA-512 of the downloaded tarball and refuses to install on mismatch. When
  a registry only exposes the legacy `dist.shasum` (SHA-1), it falls back to
  that with a logged warning. If a registry provides neither, the install is
  refused rather than installing unverifiable bytes.
- **GitHub release** - when the release asset exposes a `digest`
  (`sha256:<hex>`), the downloaded bytes are verified against it (fail-closed on
  mismatch). GitHub does not yet expose asset digests universally, so when it is
  absent the platform records the computed SHA-256 without failing.
- **File upload** - the operator-provided bytes are stored and pinned as-is;
  there is no external digest to compare against, so the pin established here is
  what protects subsequent reloads.

**Pinning.** Regardless of source, the canonical lower-case hex SHA-256 of the
artifact tarball is written to the plugin's `plugins.installed_digest` column at
install time (it equals the artifact store's `content_hash`). Because it lives
in shared Postgres, every pod reads the same pinned value.

**At reload / bootstrap time**, when a freshly spun pod (or an install
broadcast) re-hydrates a plugin from `plugin_artifacts`, the platform re-hashes
the stored tarball bytes and compares to the pinned digest:

- **Match** - the plugin loads normally.
- **Mismatch** - tamper is assumed; that plugin is refused (fail-closed) and the
  failure is logged, but the rest of the platform continues to boot.
- **No pinned digest** (a plugin installed before integrity pinning existed) -
  the digest is backfilled from the current bytes and the plugin loads. The
  `installed_digest` column is nullable precisely so these legacy rows keep
  working; a missing value means "not yet pinned", not "fail".

> [!NOTE]
> This is integrity *pinning*, not author *trust*. It guarantees the bytes you
> install are the bytes the source published and have not changed since, but it
> does not by itself prove the publisher is who they claim to be. Cryptographic
> signature verification against a trust store is a separate, future layer.

## Frontend remote names

The host loads a plugin's frontend as a Module Federation remote whose name is derived from the package name: `@acme/widget-frontend` becomes `acme_widget_frontend` (every non-alphanumeric character becomes `_`). The derivation is not injective: `@acme/widget-frontend` and `@acme-widget/frontend` give the same name, and the host registers remotes with `force: true`, so a second package would silently replace the first one's frontend. Published remotes embed the name at build time, so the derivation can never change. Instead the collision is refused:

- At install, the compatibility check lists a `remote-name-collision` issue naming both packages and the install stops.
- `checkstack-scripts doctor` reports the same collision between the frontends it audits and the workspace's packages.

Rename one of the two packages to fix it.

## See also

- [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/): scaffold to published package
- [Plugin doctor](/checkstack/developer-guide/tooling/plugin-doctor/): every check `plugin-pack` runs
- [Developing plugins in isolation](/checkstack/developer-guide/getting-started/plugin-development/): the dev loop
- [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/): package types and layering
- [Plugin system architecture](/checkstack/developer-guide/architecture/plugin-system/): how plugins load at runtime
- [Backend plugin development](/checkstack/developer-guide/backend/plugins/) and [frontend plugin development](/checkstack/developer-guide/frontend/plugins/)
- [Backend test utilities](/checkstack/developer-guide/testing/backend-utilities/) and [frontend testing](/checkstack/developer-guide/testing/frontend-testing/): test before you pack
- [`plugin-release.yml`](/checkstack/examples/plugin-release.yml): GitHub Actions release workflow template
- [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/): the operator side
