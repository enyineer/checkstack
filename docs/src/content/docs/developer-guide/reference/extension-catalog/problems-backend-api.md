---
title: "Extension catalog: problems-backend-api"
description: "Slots and extension points defined by the problems-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/problems-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `problems.kind`

Register problem kinds.

- Export: `problemKindExtensionPoint` from `@checkstack/problems-backend-api`
- Defined in: `core/problems-backend-api/src/extension-points.ts`
- Interface: `ProblemKindExtensionPoint`

Interface (`ProblemKindExtensionPoint`):

```ts
register<TKey extends ProblemKey, TEvidence extends ProblemEvidence>(input: ProblemKindRegisterInput<TKey, TEvidence>): ProblemKindHandle<TKey, TEvidence>;
```

Usage:

```ts
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(problemKindExtensionPoint).register(/* input: ProblemKindRegisterInput<TKey, TEvidence> */);
```

### `problems.linkType`

Register problem link types.

- Export: `problemLinkTypeExtensionPoint` from `@checkstack/problems-backend-api`
- Defined in: `core/problems-backend-api/src/extension-points.ts`
- Interface: `ProblemLinkTypeExtensionPoint`

Interface (`ProblemLinkTypeExtensionPoint`):

```ts
register(input: ProblemLinkTypeRegisterInput): ProblemLinkHandle;
```

Usage:

```ts
import { problemLinkTypeExtensionPoint } from "@checkstack/problems-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(problemLinkTypeExtensionPoint).register(/* input: ProblemLinkTypeRegisterInput */);
```

### `problems.muteSource`

Register problem mute sources.

- Export: `problemMuteSourceExtensionPoint` from `@checkstack/problems-backend-api`
- Defined in: `core/problems-backend-api/src/extension-points.ts`
- Interface: `ProblemMuteSourceExtensionPoint`

Interface (`ProblemMuteSourceExtensionPoint`):

```ts
register(input: { source: ProblemMuteSource }): ProblemMuteHandle;
```

Usage:

```ts
import { problemMuteSourceExtensionPoint } from "@checkstack/problems-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(problemMuteSourceExtensionPoint).register(/* input: { source: ProblemMuteSource } */);
```
