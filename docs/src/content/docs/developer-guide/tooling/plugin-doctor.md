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
| `manifest`            | all        | `package.json` passes the install-time schema, the entry point exists, bundle siblings are in the workspace |
| `layering`            | plugin     | in a single-package plugin, common imports neither sibling and the frontend and backend never import each other |
| `plugin-id`           | all        | `checkstack.pluginId`, when set, equals the `pluginId` in the code               |
| `metadata`            | all        | `definePluginMetadata` carries a display `title`                                 |
| `ai-exposure`         | common     | every contract procedure declares `meta.ai`                                      |
| `api-docs`            | common     | every procedure documents what it does                                           |
| `input-bounds`        | common     | strings and arrays in procedure inputs are bounded                               |
| `ia-placement`        | frontend   | every route declares a valid place in the information architecture               |
| `manage-capabilities` | frontend   | route and settings gates cover the team capability of the types they manage      |
| `config-bounds`       | backend    | registered config schemas are described and bounded                              |

Each finding names the check, the package and what to fix.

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

Declare the plugin id in code only, in `definePluginMetadata({ pluginId, title })`. `plugin-pack` writes `checkstack.pluginId` into the packed `package.json`, and doctor fails when a hand-written value disagrees with the code. Scaffolded plugins no longer carry the field.
