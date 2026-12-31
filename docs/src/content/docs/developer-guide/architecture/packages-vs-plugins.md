---
title: "Packages vs plugins"
description: "Where code lives in the monorepo: core versus plugins, the package types, the single-package plugin form and the layering rules that keep them apart."
---

The monorepo has two places for code, `core/` and `plugins/`, and every package declares a type in its `package.json`. This page explains how to choose a location for new code, what each package type means, and the dependency rules between them.

## Core versus plugins

| Directory | Purpose | Examples |
|-----------|---------|----------|
| `core/` | Platform packages the product cannot run without: infrastructure, the shared APIs and the core feature plugins | `backend`, `backend-api`, `auth-*`, `catalog-*`, `healthcheck-*`, `incident-*`, `queue-*`, `notification-*` |
| `plugins/` | Replaceable providers, strategies and integrations that implement an interface a core package defines | `auth-github-backend`, `healthcheck-http-backend`, `notification-slack-backend`, `queue-bullmq-backend` |

Create code in `core/` when the platform depends on it to operate, when it defines contracts other packages build on, or when removing it would break the product. Create code in `plugins/` when it is one of several interchangeable implementations (an auth provider, a health check strategy, a notification channel), can be absent without breaking the platform, and plugs into an extension point a core package owns.

The directory is a repository convention, not a runtime distinction: a plugin under `core/` and one under `plugins/` load the same way and can both be installed or removed through the Plugin Manager unless they are bundled with the host. Dependencies point from `plugins/` to `core/`, never the other way round.

## Package types

Every package declares `checkstack.type` in its `package.json`. The ESLint rule `enforce-package-metadata` accepts exactly these values:

| `checkstack.type` | What it is | Entry point | Loaded by |
|-------------------|------------|-------------|-----------|
| `common` | Contract, access rules, routes, schemas and types shared by both sides | `src/index.ts` | Imported by backend and frontend packages |
| `backend` | A backend plugin: `createBackendPlugin` | `src/index.ts` | The backend plugin loader |
| `frontend` | A frontend plugin: `createFrontendPlugin`, built as a federation remote | `src/index.tsx` | The frontend host |
| `backend-api` | A plugin's backend contract: the extension points, hooks and interfaces other plugins' backends import instead of its `-backend` (see below) | `src/index.ts` | Imported by other backends; the plugin discovery skips it |
| `plugin` | A whole plugin as ONE package (see below) | `./common`, `./backend`, `./frontend` exports | Both loaders |
| `tooling` | Libraries, build tools and test utilities that are not installable plugins: `backend-api`, `frontend-api`, `ui`, `scripts`, the test utilities and so on | none | Never; the plugin discovery skips them |

`bun run create --kind backend-api` scaffolds a contract package, and `bun run create <name> --with-backend-api` adds one to a full plugin (see [Backend contract packages](#backend-contract-packages)). `bun run create --kind node|react` scaffolds a plain library package (a Node or a React library with an `exports` entry) for code that does not belong to a plugin, such as a shared parser. The scaffold declares `"checkstack": { "type": "tooling" }`, like the other library packages in `core/`, so it passes `bun run lint` (`enforce-package-metadata`) and plugin discovery skips it.

A `checkstack` block can also carry:

| Field | Meaning |
|-------|---------|
| `pluginId` | The plugin's id. It must equal the `pluginId` in the package's `definePluginMetadata({ pluginId, title })`; `plugin-pack` writes it and `doctor` fails on a mismatch. |
| `engines` | The host range the plugin runs on, a semver range of the platform release such as `"^1.0.0"`. First-party `@checkstack/*` packages need none. See [Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/#host-compatibility-checkstackengines). |
| `apiVersion` | The plugin API generation the plugin was built against (`1`). The host refuses a newer one than it serves. |
| `satellite` | `true` when the package also runs on [satellites](/checkstack/developer-guide/architecture/satellite/). |
| `publicApi` | On a library, contract or common package of this repository: whether plugin authors compile against it. `true` puts its declarations under the [API report](/checkstack/developer-guide/architecture/api-versioning/), so a change of a signature shows up in review. |
| `bundle` | On the primary package of a three-package plugin, the sibling packages packed with it. Not used by the single-package form. |

### Package naming

| Type | Backend | Common | Frontend |
|------|---------|--------|----------|
| In `core/` | `core/{name}-backend` | `core/{name}-common` | `core/{name}-frontend` |
| In `plugins/` | `plugins/{name}-backend` | `plugins/{name}-common` | `plugins/{name}-frontend` |

The npm scope is `@checkstack/`, so `core/catalog-backend` is `@checkstack/catalog-backend`. The plugin id (`catalog`) is the part before the suffix, is lowercase letters, digits and single dashes, and never changes once released: it keys database schemas, role grants and stored configuration.

## The shapes of one plugin

A plugin takes one of two shapes:

| Shape | Packages | `checkstack.type` | Used by |
|-------|----------|-------------------|---------|
| Three packages | `{name}-common`, `{name}-backend`, `{name}-frontend` | `common`, `backend`, `frontend` | Every plugin in this repository |
| Single package | `{name}` with `src/common`, `src/backend`, `src/frontend` | `plugin` | Standalone plugins built outside the monorepo (`bun create checkstack-plugin`) |

Both load the same way at runtime and install through the Plugin Manager. The single package exposes `./common`, `./backend` and `./frontend` in its `exports` map (sources `src/common/index.ts`, `src/backend/index.ts` and `src/frontend/index.tsx`) and builds one frontend remote. Do not migrate a core plugin to the single form: its parts are published and versioned separately. See [Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/#single-package-plugins).

## Scaffolding

`bun run create` scaffolds a full plugin (common, backend and frontend) by default. Pass flags to skip the prompts:

```bash
# A package set in core/
bun run create auth-oauth --kind full --location core --yes

# A replaceable plugin
bun run create auth-okta --kind full --location plugins --yes

# The same plugin as ONE package (checkstack.type "plugin")
bun run create auth-okta --single --location plugins --yes

# One package of one kind
bun run create my-parser --kind node --location plugins --yes
```

It writes one root changeset for the packages it created and refreshes the TypeScript references. `--single` cannot be combined with another `--kind`.

## Layering rules

Three rules keep the packages apart. They hold for both locations and are checked in CI.

### Package types

`checkstack/enforce-architecture-deps` (part of `bun run lint`) restricts what each type may import:

| Type | May import |
|------|------------|
| Common | Common packages, plus `@checkstack/frontend-api` for slot and route definitions |
| Frontend | Frontend and common packages |
| Backend | Backend and common packages |

A `-common` package is a leaf: it carries contracts, schemas, types and pure helpers, and never depends on a `-backend` or `-frontend` package. A `-backend-api` package is a leaf too: it never depends on a `-backend` or `-frontend` package. See [Dependency linter](/checkstack/developer-guide/tooling/dependency-linter/).

### Backend contract packages

A domain plugin's `-backend` never depends on another domain plugin's `-backend`, and a domain `-frontend` never depends on another domain `-frontend`. What two domain backends share goes into the owner's `-backend-api` package (`checkstack.type: "backend-api"`): extension points, hook definitions, contributor and reader interfaces and constants. It depends on `@checkstack/backend-api`, `@checkstack/common`, the plugin's own `-common` and `zod`, and never on a `-backend` or `-frontend`. Any other plugin's backend may depend on it.

```ts
// healthcheck-backend-api: the contract
export const healthCheckHooks = { checkCompleted: defineHook({ /* ... */ }) } as const;
```

```ts
// anomaly-backend: subscribes without importing healthcheck-backend
import { healthCheckHooks } from "@checkstack/healthcheck-backend-api";
```

[Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/) lists the first-party contract packages. A third-party plugin applies the same rule: it depends on a core domain plugin's `-backend-api` (never its `-backend`), and `checkstack-scripts doctor` fails when it does not. A single-package plugin has no contract package; use the three-package form when other plugins need to extend your backend.

### Specific to general

A platform package (auth, automation, AI, integrations, command palette, status pages, notifications and the other cross-cutting mechanisms) must never import a domain package (catalog, health checks, incidents and the other concrete features), not even its `-common`. When a platform package needs domain data or behavior, it defines an extension point and the domain plugin contributes the implementation. `bun run check:dependency-direction` enforces this with no allowlist. See [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/).

### Inside a single package

A single package has no package boundary between its parts, so `doctor` checks its import graph instead (the `layering` check):

- `src/common` imports neither `src/backend` nor `src/frontend`.
- `src/backend` never imports `src/frontend`.
- `src/frontend` never imports `src/backend`, which would bundle server code and database drivers into the browser remote.

Move what both sides need into `src/common`. See [Plugin doctor](/checkstack/developer-guide/tooling/plugin-doctor/).

## How a plugin implements an interface

A provider plugin does not implement a loose interface by convention. The owning package defines an extension point, and the plugin contributes through `env.getExtensionPoint`. For example, a notification channel registers its strategy with the notification backend:

```ts
import { createBackendPlugin } from "@checkstack/backend-api";
import { notificationStrategyExtensionPoint } from "@checkstack/notification-backend-api";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env.getExtensionPoint(notificationStrategyExtensionPoint).register(myStrategy);
      },
    });
  },
});
```

Every extension point and slot, with its owner and a usage example, is in the generated [extension catalog](/checkstack/developer-guide/reference/extension-catalog/); [How to contribute to each extension point](/checkstack/developer-guide/reference/how-to-contribute/) is the task-oriented index. The registration API is described in [Backend plugin development](/checkstack/developer-guide/backend/plugins/#extension-points).

## Next steps

- [Plugin system architecture](/checkstack/developer-guide/architecture/plugin-system/)
- [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/)
- [Contributing](/checkstack/developer-guide/getting-started/contributing/)
- [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/)
