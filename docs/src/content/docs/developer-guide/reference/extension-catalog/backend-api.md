---
title: "Extension catalog: backend-api"
description: "Slots and extension points defined by the backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `ai.configRegistryValidator`

Contribute the validator of a config registry your plugin owns. Every `registryConfig` marker in a contract needs exactly one validator (`scripts/registry-config-validators.test.ts` enforces it).

- Export: `configRegistryValidatorExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/config-registry-validator.ts`
- Interface: `ConfigRegistryValidatorExtensionPoint`

Interface (`ConfigRegistryValidatorExtensionPoint`):

```ts
register(validator: ConfigRegistryValidator): void;
```

Usage:

```ts
import { configRegistryValidatorExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(configRegistryValidatorExtensionPoint).register(validator); // validator: ConfigRegistryValidator
```

### `cache.backend`

Register a cache backend (in-memory, Redis, ...) that the cache manager can select.

- Export: `cacheBackendExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/infrastructure-extension-points.ts`
- Interface: `CacheBackendExtensionPoint`

Interface (`CacheBackendExtensionPoint`):

```ts
register(plugin: CachePlugin<unknown>): void;
```

Usage:

```ts
import { cacheBackendExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(cacheBackendExtensionPoint).register(plugin); // plugin: CachePlugin<unknown>
```

### `core.publicHost`

Register a resolver that maps a custom-domain Host header to a public surface (for example a status page).

- Export: `publicHostResolverExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/public-host.ts`
- Interface: `PublicHostResolverExtensionPoint`

Interface (`PublicHostResolverExtensionPoint`):

```ts
/** Throws, naming both plugins, when the id is already registered. */
register(resolver: PublicHostResolver): void;
```

Usage:

```ts
import { publicHostResolverExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(publicHostResolverExtensionPoint).register(resolver); // resolver: PublicHostResolver
```

### `core.publicPath`

Declare a same-origin path prefix whose pages are public and render through the lean public bundle.

- Export: `publicPathExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/public-path.ts`
- Interface: `PublicPathExtensionPoint`

Interface (`PublicPathExtensionPoint`):

```ts
/** Declare a path prefix (e.g. `/statuspage/view`) whose pages are public and must render via the lean public bundle. A request whose pathname equals the prefix or starts with `${prefix}/` is treated as public. */
register(def: { pathPrefix: string }): void;
/** Let other sites show the pages under this prefix in a frame. Every other page refuses framing. Only for a surface made to be embedded or left on a screen, where a click can change nothing. */
allowFraming(def: { pathPrefix: string }): void;
```

Usage:

```ts
import { publicPathExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(publicPathExtensionPoint).register(def); // def: { pathPrefix: string }
```

### `pluginmanager.installer`

Register a plugin install source (a registry, an artifact store, ...) that the install UI offers next to npm, tarball upload and GitHub releases.

- Export: `pluginInstallerExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/plugin-source.ts`
- Interface: `PluginInstallerExtensionPoint`

Interface (`PluginInstallerExtensionPoint`):

```ts
register(installer: PluginInstaller): void;
```

Usage:

```ts
import { pluginInstallerExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(pluginInstallerExtensionPoint).register(installer); // installer: PluginInstaller
```

### `queue.backend`

Register a queue backend (in-memory, BullMQ, ...) that the queue manager can select.

- Export: `queueBackendExtensionPoint` from `@checkstack/backend-api`
- Defined in: `core/backend-api/src/infrastructure-extension-points.ts`
- Interface: `QueueBackendExtensionPoint`

Interface (`QueueBackendExtensionPoint`):

```ts
register(plugin: QueuePlugin<unknown>): void;
```

Usage:

```ts
import { queueBackendExtensionPoint } from "@checkstack/backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(queueBackendExtensionPoint).register(plugin); // plugin: QueuePlugin<unknown>
```
