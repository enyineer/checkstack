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
bun run test
```

Inside the monorepo, use `bun run create`. Without `--family` the prompt offers **family** as a kind and then lists every family:

```bash
bun run create acme --family notification-channel --location plugins --yes
bun install
```

The directory is the name you typed (`acme`). The plugin id gets the family's prefix, so `acme` becomes `notification-acme` and the package `@acme/notification-acme-backend`. A name that already starts with the prefix is kept as it is. `--family` decides the packages itself, so it cannot be combined with `--kind`, `--single`, `--packages` or `--with-backend-api`.

## The families

| Family | Prefix | Packages | Extension point | Imported from |
| --- | --- | --- | --- | --- |
| `healthcheck-strategy` | `healthcheck-` | backend | `healthCheckStrategyExtensionPoint` | `@checkstack/healthcheck-backend-api` |
| `notification-channel` | `notification-` | backend | `notificationStrategyExtensionPoint` | `@checkstack/notification-backend-api` |
| `auth-strategy` | `auth-` | backend | `authStrategyExtensionPoint` | `@checkstack/auth-backend-api` |
| `integration-provider` | `integration-` | backend | `integrationProviderExtensionPoint` | `@checkstack/integration-backend` |
| `automation-action` | `automation-` | backend | `automationActionExtensionPoint` | `@checkstack/automation-backend-api` |
| `storage-backend` | `storage-` | backend | `storageAdapterExtensionPoint` | `@checkstack/storage-backend-api` |
| `cache-backend` | `cache-` | backend | `cacheBackendExtensionPoint` | `@checkstack/backend-api` |
| `queue-backend` | `queue-` | backend | `queueBackendExtensionPoint` | `@checkstack/backend-api` |
| `secrets-backend` | `secrets-` | backend | `secretBackendExtensionPoint` | `@checkstack/secrets-backend-api` |
| `speech-engine` | `speech-` | backend | `ttsEngineExtensionPoint` | `@checkstack/voice-backend-api` |
| `status-widget` | `status-widget-` | common, backend, frontend | `statusWidgetTypeExtensionPoint` | `@checkstack/status-page-backend-api` |
| `dashboard-widget` | `dashboard-widget-` | common, backend, frontend | `dashboardBlockExtensionPoint` | `@checkstack/dashboards-backend-api` |
| `flow-node-type` | `flow-node-` | backend | `flowNodeTypeExtensionPoint` | `@checkstack/voice-backend-api` |

The `speech-engine` example also contributes a speech-to-text engine through `speechToTextEngineExtensionPoint`. The `integration-provider` family imports from `@checkstack/integration-backend` because that plugin does not have a `-backend-api` contract package yet; every other family depends on a contract package only.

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

`status-widget` and `dashboard-widget` write the usual trio, because the widget has a part the browser draws: `-common` (the plugin metadata and the schemas or spec both sides share), `-backend` (the registration) and `-frontend` (the renderer). The backend lists the two siblings in `checkstack.bundle`.

Every example follows the same rules, which are the rules of the platform's own plugins:

- **Public packages only.** The package depends on `@checkstack/backend-api`, `@checkstack/common` and the family's contract package, never on another plugin's `-backend`. `bun run doctor` enforces this.
- **Config is a `Versioned` zod schema.** Every field is described and bounded, secrets use `secret()`, and the example test runs `auditConfigBounds` over the schema.
- **Labels are `Text`.** Every user-visible string is a plain string or a localized `Text`.
- **Ids are local.** You contribute `acme`; the host stores `notification-acme.acme`. The persisted id never changes after release.
- **The manifest states what it was built against.** `checkstack.apiVersion` is the plugin API generation (`PLUGIN_API_VERSION` of `@checkstack/common`), `checkstack.engines` the Checkstack releases it supports, and `checkstack.pluginId` matches the code. The family itself is not written into the manifest.
- **`zod` matches the host.** The scaffold declares the range the host shares (`HOST_SHARED_DEPENDENCIES.zod`), because a schema of another zod major is a different type and runtime.

## Check what you scaffolded

Every family and both plain layouts are rendered in CI into a throwaway workspace that looks like your repository (your own scope, the platform's published packages in `node_modules`), and then:

- `tsgo` typechecks every package;
- `bun test` runs the tests the scaffold ships;
- `checkstack-scripts doctor` reports zero findings;
- the package imports only the public surface: every `@checkstack/*` import is a declared dependency of a published package, and every imported name exists in that package's export snapshot.

The guard is `core/scripts/src/scaffold/scaffold-families.typecheck.test.ts`. When you change a contract that a family uses, this test fails until the template is updated, so a scaffold never lags behind the platform.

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
  dependencies: { backend: { host: ["@checkstack/cache-api"] } },
}
```

1. Add the entry (and its id to `FAMILY_IDS`).
2. Add `core/scripts/src/templates/families/<id>/<package type>/src/*.hbs`. The shared files (`tsconfig.json`, `README.md`, the vite config of a frontend, `plugin-metadata.ts` of a backend-only family) come from `templates/families/_shared`. The `package.json` is built from the registry.
3. Add a row to the table above.
4. Run `bun run test core/scripts`. The guard scaffolds the new family and typechecks, tests and audits it.

Base the template on a real first-party plugin of the family and register through the current object-argument APIs. The `api-report/*.api.md` files list what each contract package exports.
