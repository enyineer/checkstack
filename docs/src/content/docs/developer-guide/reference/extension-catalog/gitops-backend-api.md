---
title: "Extension catalog: gitops-backend-api"
description: "Slots and extension points defined by the gitops-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/gitops-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `gitops.entityKind`

Extension point for entity kinds. Plugins use it during their `register()` phase to register kinds and spec extensions for the GitOps reconciler.

- Export: `entityKindExtensionPoint` from `@checkstack/gitops-backend-api`
- Defined in: `core/gitops-backend-api/src/kind.ts`
- Interface: `GitOpsKindExtensionPoint`

Interface (`GitOpsKindExtensionPoint`):

```ts
/** Register a new entity kind (e.g., catalog registers "System"). The registry groups kinds by the registering plugin. */
register<TSpec>(definition: EntityKindDefinition<TSpec>): void;
/** Extend an existing kind's spec (e.g., healthcheck extends "System"). The extending plugin is credited on the kind's page. */
registerKindExtension<TExtensionSpec>(definition: EntityKindExtensionDefinition<TExtensionSpec>): void;
/** Register documentation for a specific field variant within a kind's spec. */
registerSpecSchemaDocumentation(params: { apiVersion: string; kind: string; } & SpecSchemaDocumentation): void;
/** Register a lazy provider of spec-schema documentation. The provider is invoked each time the kind registry is described, so the entries it returns always reflect the current state of whatever it reads. Prefer this over `registerSpecSchemaDocumentation` when the docs derive from registries populated with no guaranteed ordering. */
registerSpecSchemaDocumentationProvider(provider: SpecSchemaDocumentationProvider): void;
```

Usage:

```ts
import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(entityKindExtensionPoint).register(definition); // definition: EntityKindDefinition<TSpec>
```

### `gitops.providerType`

Register a repository provider type (config form and scraper) with GitOps.

- Export: `gitopsProviderTypeExtensionPoint` from `@checkstack/gitops-backend-api`
- Defined in: `core/gitops-backend-api/src/provider-type.ts`
- Interface: `GitOpsProviderTypeExtensionPoint`

Interface (`GitOpsProviderTypeExtensionPoint`):

```ts
/** Register a repository provider type. The stored id becomes `<contributingPluginId>.<type.id>`; a duplicate throws naming both plugins. */
register(type: GitOpsProviderType): void;
```

Usage:

```ts
import { gitopsProviderTypeExtensionPoint } from "@checkstack/gitops-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(gitopsProviderTypeExtensionPoint).register(type); // type: GitOpsProviderType
```
