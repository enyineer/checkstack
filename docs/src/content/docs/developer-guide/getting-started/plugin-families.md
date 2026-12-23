---
title: "Start from a plugin family"
description: "Scaffold a plugin of a known kind (a health-check strategy, a notification channel, a storage adapter, a widget, ...) with a working example and a test."
sidebar:
  order: 3
---

A plugin family is a kind of plugin that contributes to one extension point of a platform plugin: a health-check strategy, a notification channel, a storage adapter. `--family <id>` renders a minimal but complete example of that kind: a config schema, a real implementation, the registration through the real extension point and a test that runs the real `register()` and `init()`. You replace the example with your own implementation instead of reading a contract and writing the wiring from scratch.

For a blank plugin with a contract, a database table and a page, see [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/). For the interface behind each extension point, see [How to contribute X](/checkstack/developer-guide/reference/how-to-contribute/).

## Scaffold a family

Outside the monorepo, pass the family to `create-checkstack-plugin`. It writes the standalone workspace (root `package.json`, CI, changeset config) and the family's packages under `packages/`:

```bash
bunx create-checkstack-plugin@latest acme --family notification-channel --scope acme --yes
cd acme
bun install
bun run dev
```

The scaffolder prints where to look for the example in the app: for a channel, it is
in the list of delivery channels. The dev server runs the plugin your
example contributes to, so nothing else has to be installed.

Inside the monorepo, use `bun run create`. Without `--family` the prompt offers **family** as a kind and then lists every family:

```bash
bun run create acme --family notification-channel --location plugins --yes
bun install
bun run generate   # adds the plugin to the repository's snapshots
```

The directory is the name you typed (`acme`). The plugin id gets the family's prefix, so `acme` becomes `notification-acme` and the package `@acme/notification-acme-backend`. A name that already starts with the prefix is kept as it is. `--family` decides the packages itself, so it cannot be combined with `--kind`, `--single`, `--packages` or `--with-backend-api`.

## The families

| Family | Prefix | Packages | Extension point | Imported from |
| --- | --- | --- | --- | --- |
| `healthcheck-strategy` | `healthcheck-` | backend | `healthCheckStrategyExtensionPoint` | `@checkstack/healthcheck-backend-api` |
| `notification-channel` | `notification-` | backend | `notificationStrategyExtensionPoint` | `@checkstack/notification-backend-api` |
| `auth-strategy` | `auth-` | backend | `authStrategyExtensionPoint` | `@checkstack/auth-backend-api` |
| `integration-provider` | `integration-` | backend | `integrationProviderExtensionPoint` | `@checkstack/integration-backend-api` |
| `automation-action` | `automation-` | backend | `automationActionExtensionPoint` | `@checkstack/automation-backend-api` |
| `storage-backend` | `storage-` | backend | `storageAdapterExtensionPoint` | `@checkstack/storage-backend-api` |
| `cache-backend` | `cache-` | backend | `cacheBackendExtensionPoint` | `@checkstack/backend-api` |
| `queue-backend` | `queue-` | backend | `queueBackendExtensionPoint` | `@checkstack/backend-api` |
| `secrets-backend` | `secrets-` | backend | `secretBackendExtensionPoint` | `@checkstack/secrets-backend-api` |
| `speech-engine` | `speech-` | backend | `ttsEngineExtensionPoint` | `@checkstack/voice-backend-api` |
| `status-widget` | `status-widget-` | common, backend, frontend | `statusWidgetTypeExtensionPoint` | `@checkstack/status-page-backend-api` |
| `dashboard-widget` | `dashboard-widget-` | common, backend, frontend | `dashboardBlockExtensionPoint` | `@checkstack/dashboards-backend-api` |
| `flow-node-type` | `flow-node-` | backend | `flowNodeTypeExtensionPoint` | `@checkstack/voice-backend-api` |

The `speech-engine` example also contributes a speech-to-text engine through `speechToTextEngineExtensionPoint`. The `integration-provider` family imports from `@checkstack/integration-backend-api` because that plugin does not have a `-backend-api` contract package yet; every other family depends on a contract package only.

> [!NOTE]
> The table is checked against the family registry (`core/scripts/src/scaffold/families.ts`) by a test, so a family cannot be added or renamed without this page changing with it.

## What you get

A backend-only family writes one package. This is `notification-channel`:

```text
notification-acme-backend/
  package.json          # checkstack.type "backend", pluginId, engines, apiVersion
  tsconfig.json
  README.md
  src/
    plugin-metadata.ts  # definePluginMetadata({ pluginId, title }): the id lives here, once
    strategy.ts         # the implementation: config schema, send()
    index.ts            # createBackendPlugin: registers through the extension point
    strategy.test.ts    # bun:test with @checkstack/test-utils-backend
```

`status-widget` and `dashboard-widget` write the usual trio, because the widget has a part the browser draws: `-common` (the plugin metadata and the schemas or spec both sides share), `-backend` (the registration) and `-frontend` (the renderer). The status-page frontend also exposes `public-plugin.tsx`, the part a public page on a custom domain loads. The backend lists the two siblings in `checkstack.bundle`.

Every example follows the same rules, which are the rules of the platform's own plugins:

- **Public packages only.** The package depends on `@checkstack/backend-api`, `@checkstack/common` and the family's contract package, never on another plugin's `-backend`. `bun run doctor` enforces this.
- **Config is a `Versioned` zod schema.** Every field is described and bounded, secrets use `secret()`, and the example test runs `auditConfigBounds` over the schema.
- **Labels are `Text`.** Every user-visible string is a plain string or a localized `Text`.
- **Ids belong to the plugin.** Most extension points take a local id: you contribute `acme`, the host stores `notification-acme.acme`. Some (storage, secrets, sign-in) take the full id, which the example builds with `qualifyId`. The stored id never changes after release.
- **The manifest states what it was built against.** `checkstack.apiVersion` is the plugin API generation (`PLUGIN_API_VERSION` of `@checkstack/common`), `checkstack.engines` the Checkstack releases it supports, and `checkstack.pluginId` matches the code. The family itself is not written into the manifest.
- **`zod` matches the host.** The scaffold declares the range the host shares (`HOST_SHARED_DEPENDENCIES.zod`), because a schema of another zod major is a different type and runtime.

## Every family works the first time

CI scaffolds every family and both plain layouts the way you do: with the published
command line tool, from packages as they are on npm, in an environment that holds
nothing but Bun and git. For each it runs `bun install`, `doctor`, `compat`,
`typecheck`, `lint`, `test`, `generate` and `pack`, starts `bun run dev`, signs in
and looks for the example on the page of the plugin it contributes to, and saves a
syntax error and its fix. The test is
`core/create-checkstack-plugin/src/scaffold-matrix.it.test.ts`.

A faster guard, `core/scripts/src/scaffold/scaffold-families.typecheck.test.ts`,
renders the same scaffolds against the repository's own packages on every test run.
When you change a contract that a family uses, it fails until the template follows.

## Add a family

A family is one entry in the registry plus a template directory. There is no other list to keep in step:

```ts
// core/scripts/src/scaffold/families.ts
{
  id: "cache-backend",
  label: "Cache backend",
  description: "Where the shared platform cache lives (Redis, Memcached, ...).",
  packageTypes: ["backend"],
  namePrefix: "cache-",
  extensionPoint: {
    export: "cacheBackendExtensionPoint",
    package: "@checkstack/backend-api",
    id: "cache.backend",
  },
  modeledOn: "plugins/cache-memory-backend",
  example: "A backend that keeps entries in a Map with a per-entry TTL.",
  seeIt: { path: "/settings/queue-and-cache/cache", where: "open the Cache plugin list" },
  dependencies: { backend: { host: ["@checkstack/cache-api"] } },
}
```

1. Add the entry (and its id to `FAMILY_IDS`).
2. Add `core/scripts/src/templates/families/<id>/<package type>/src/*.hbs`. The shared files (`tsconfig.json`, `README.md`, the vite config of a frontend, `plugin-metadata.ts` of a backend-only family) come from `templates/families/_shared`. The `package.json` is built from the registry.
3. Add a row to the table above.
4. Run `bun run test core/scripts`. The guard scaffolds the new family and typechecks, tests and audits it.

Base the template on a real first-party plugin of the family and register through the current object-argument APIs. The `api-report/*.api.md` files list what each contract package exports.
