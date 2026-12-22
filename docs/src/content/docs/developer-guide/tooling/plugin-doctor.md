---
title: "Plugin doctor"
description: "Run checkstack-scripts doctor to audit a plugin's contract, routes, access gates and config schemas before you pack or publish it."
---

`checkstack-scripts doctor` audits a plugin package against the same rules the Checkstack monorepo enforces in CI. `plugin-pack` runs it first and refuses to pack while it reports a finding, so a plugin that passes doctor is safe to ship.

## Run it

```bash
# From a plugin package, or the root of a plugin workspace
bunx @checkstack/scripts@latest doctor

# Another directory, machine-readable
bunx @checkstack/scripts@latest doctor ./packages/widget-backend --json
```

Pointed at a package with a `checkstack` block, doctor audits that package and its `checkstack.bundle` siblings. Pointed at a workspace root, it audits every plugin package in it.

| Exit code | Meaning                                                   |
|-----------|-----------------------------------------------------------|
| `0`       | No findings                                               |
| `1`       | At least one finding                                      |
| `2`       | Doctor could not run (bad option, not a plugin directory) |

## Checks

Run `checkstack-scripts doctor --help` for the authoritative list. In summary:

| Check                 | Applies to | What it verifies                                                                 |
|-----------------------|------------|----------------------------------------------------------------------------------|
| `manifest`            | all        | `package.json` passes the install-time schema, the entry point exists, bundle siblings are in the workspace, and the author, license and repository are yours |
| `layering`            | plugin     | in a single-package plugin, common imports neither sibling and the frontend and backend never import each other |
| `compatibility`       | all        | `checkstack.engines` is present (third-party packages), a valid range with an upper bound, and includes the host release your `@checkstack/*` dependencies belong to |
| `shared-deps`         | all (frontend: singletons) | dependencies on the Module Federation singletons can be satisfied by the host, the vite config builds through `defineFederationRemote`, `zod` overlaps the host's range (^4.2.1), there is one installed copy of each package you share with the platform, and the frontend's remote name derived from the package name does not collide with another package's |
| `plugin-id`           | all        | the id is well-formed and not the id of a built-in plugin; `checkstack.pluginId`, when set, equals the `pluginId` in the code |
| `metadata`            | all        | `definePluginMetadata` carries a display `title`                                 |
| `ai-exposure`         | common     | every contract procedure declares `meta.ai`                                      |
| `api-docs`            | common     | every procedure documents what it does                                           |
| `input-bounds`        | common     | strings and arrays in procedure inputs are bounded                               |
| `procedures`          | common     | an update fills in no defaults, and a delete of a team-scoped resource declares `deletes` |
| `ia-placement`        | frontend   | every route declares a valid place in the information architecture               |
| `manage-capabilities` | frontend   | route and settings gates cover the team capability of the types they manage      |
| `settings`            | common     | settings sections are gated on a rule that may change them                       |
| `capabilities`        | common     | every access rule belongs to one capability, and capabilities name rules that exist |
| `import`              | all        | the package's modules load                                                       |
| `config-bounds`       | backend    | registered config schemas are described and bounded                              |
| `contributions`       | backend    | what you hand to an extension point has an id of your plugin, once, and the method you call exists |
| `contract`            | backend    | the contract meets the [rules the host checks](/checkstack/developer-guide/reference/boot-rules/#resources-and-contracts), and every resource it team-scopes is registered with `env.registerResource` |
| `migrations`          | backend    | the migrations in `drizzle/` produce the tables `schema.ts` declares, so a forgotten `bun run generate` or an edited old migration is found before an instance fails on it |
| `dependency-direction` | all       | a `-backend-api` contract package depends on no `-backend` or `-frontend`, and a plugin's `-backend` / `-frontend` depends on no other plugin's `-backend` / `-frontend` (platform plugins excepted). A single-package plugin (`checkstack.type` `plugin`) is checked by the parts it imports: `@acme/gadget/backend` and `@acme/gadget/frontend` count like `@acme/gadget-backend` and `@acme/gadget-frontend`, while a `-backend-api` or `/common` import is always fine |

Each finding names the check, the package and what to fix.

## Dependency direction

Doctor classifies packages by their suffix and scope, so it applies to plugins outside the monorepo. Your plugin is a domain plugin: its backend may depend on first-party platform backends (`@checkstack/auth-backend`, `@checkstack/notification-backend`, ...), on any `-common` package and on any `-backend-api` contract package, but never on another plugin's `-backend` (core or third-party). The same holds for frontends. A `-backend-api` package of your own must stay implementation-free.

```text
@acme/widget-backend (1)
  - [dependency-direction] @acme/widget-backend depends on @checkstack/healthcheck-backend. A plugin's *-backend must not depend on another plugin's *-backend. Depend on @checkstack/healthcheck-backend-api (its contract package: extension points, hooks, interfaces) or its *-common package instead.
```

Fix it by depending on `@checkstack/healthcheck-backend-api`. A dev dependency is
no coupling, so `devDependencies` may name a backend you want on your machine; what
your shipped code imports still counts. See [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/#backend-contract-packages).

## Updates and deletes

`procedures` finds two mistakes that lose data and that nothing else reports.

An update whose input has a `.default()` resets the stored value whenever the
caller leaves the field out. `.partial()` does not help: zod applies a default to a
missing optional field too. `partialUpdate` drops the defaults:

```ts
import { partialUpdate } from "@checkstack/common";

export const UpdateFeedSchema = partialUpdate(CreateFeedSchema);
```

A procedure that deletes a resource teams can be granted has to say so, or the
grants outlive the object:

```ts
deleteFeed: proc({
  // ...
  instanceAccess: { by: "id", idParam: "id" },
  deletes: { resourceType: feedResource.type, idParam: "id" },
})
```

The doctor names every `delete`, `remove`, `destroy`, `purge` or bulk procedure
that lacks it, including a `by: "global"` delete of a resource that another
procedure opens to teams. A bulk delete names its results instead:
`deletes: { resourceType: feedResource.type, resultsKey: "results" }`. A procedure
that removes something inside the object, such as `deleteFeedNote({ id, noteId })`,
needs nothing: the object keeps its grants.

## One copy of what you share

Your plugin and the platform must use the same copy of `react`, `react-dom`,
`react-router`, `@tanstack/react-query`, `zod`, `drizzle-orm` and the
`@checkstack/*` foundation. Two copies install and typecheck without a word, and
then hooks throw "Invalid hook call". `shared-deps` compares what is installed for
your package with what is installed for each `@checkstack/*` package you depend on,
and names both versions and the range or `overrides` entry that fixes it.

## Compatibility and shared dependencies

`compatibility` judges `checkstack.engines` (see
[Host compatibility](/checkstack/developer-guide/architecture/plugin-distribution/#host-compatibility-checkstackengines)).
It reports:

- a missing `engines` on a package outside the first-party `@checkstack/*` scope;
- a missing or malformed `checkstack.apiVersion` (the plugin API generation the plugin was built against; the host serves `1`) or one newer than the host serves, and an unknown field in the `checkstack` block (a typo such as `engine` is otherwise ignored);
- a value that is not a valid semver range;
- a range with no upper bound (`>=1.0.0`, `*`), which claims support for every
  future host;
- a range that excludes the host release the plugin's `@checkstack/*`
  dependencies belong to. Doctor reads that release from the installed
  `@checkstack/backend` (`src/generated/release-version.ts`, the release it
  shipped with) or, inside the monorepo, from `core/release`. When neither is
  found this last rule is skipped.

```text
[compatibility] checkstack.engines "^2.0.0" excludes Checkstack 1.4.2, the release
your @checkstack/* dependencies belong to (@checkstack/backend ships with it). A plugin
must accept the host it is built against. Set engines to "^1.0.0" or build against the
@checkstack/* packages of a release that "^2.0.0" covers.
```

`shared-deps` applies to packages with a frontend part. The host shares one
copy of `react`, `react-dom`, `react-router`, `@tanstack/react-query` and
`@checkstack/frontend-api` with every plugin (Module Federation singletons), so
the plugin uses the host's copy at runtime, whatever it built against. Doctor
flags a declared range (in `dependencies`, `devDependencies` or
`peerDependencies`) that cannot overlap the range the host shares, and a vite
config that does not build through `defineFederationRemote`, which leaves the
singletons unshared and bundles a second React. The shared set is read from
`@checkstack/frontend-api` (`FEDERATION_SHARED`), the same declaration the host
and every remote build from; doctor keeps no list of its own.

## Single-package plugins

For a package with `checkstack.type: "plugin"`, doctor audits the three entry
points (`exports` `./common`, `./backend`, `./frontend`) as one package. The
report lists it once:

```text
Checked 1 package(s): @acme/widget (plugin: common, backend, frontend)
```

The `manifest` check also verifies that `files` ships `src`, `dist` (and
`drizzle` when migrations exist) and that a `build` script builds the frontend
remote.

## Limits

- Doctor cannot verify a `parentRoute` that points at a route of a plugin it does not load; such parents are accepted.
- A capability that requires a capability contributed by the host is not resolved in isolation and can be reported.

## Plugin id once

Declare the plugin id in code only, in `definePluginMetadata({ pluginId, title })`. `plugin-pack` writes `checkstack.pluginId` into the packed `package.json`, and doctor fails when a hand-written value disagrees with the code. Scaffolded plugins do not carry the field.
