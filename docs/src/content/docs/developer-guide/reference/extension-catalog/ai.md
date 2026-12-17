---
title: "Extension catalog: ai"
description: "Slots and extension points defined by the ai plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/ai-backend`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `ai.guidance`

Contribute a domain guidance section (how to use a plugin's AI tools well) to the chat prompt, MCP instructions and `ai.getGuidance`.

- Export: `aiGuidanceExtensionPoint` from `@checkstack/ai-backend`
- Defined in: `core/ai-backend/src/extension-points.ts`
- Interface: `AiGuidanceExtensionPoint`

Interface (`AiGuidanceExtensionPoint`):

```ts
register(section: AiGuidanceSection): void;
```

Usage:

```ts
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(aiGuidanceExtensionPoint).register(/* section: AiGuidanceSection */);
```

### `ai.skill`

Contribute a builtin AI skill, a reusable prompt template shown in the chat skill picker.

- Export: `aiSkillExtensionPoint` from `@checkstack/ai-backend`
- Defined in: `core/ai-backend/src/extension-points.ts`
- Interface: `AiSkillExtensionPoint`

Interface (`AiSkillExtensionPoint`):

```ts
register(skill: AiSkillDefinitionInput): void;
```

Usage:

```ts
import { aiSkillExtensionPoint } from "@checkstack/ai-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(aiSkillExtensionPoint).register(/* skill: AiSkillDefinitionInput */);
```

### `ai.systemScope`

Supply the access rules that gate acting on a system, and the system deletions that remove its memories, so system-scoped AI memories can be authorized and cleaned up without ai-backend importing the catalog.

- Export: `aiSystemScopeExtensionPoint` from `@checkstack/ai-backend`
- Defined in: `core/ai-backend/src/system-scope.ts`
- Interface: `AiSystemScopeExtensionPoint`

Interface (`AiSystemScopeExtensionPoint`):

```ts
register(scope: AiSystemScope): void;
/** The plugin that owns systems contributes their deletions: `system`-scoped memories of a deleted system are deleted with it. `subscribe` is handed the listener once ai-backend is initialised; the owner calls it (once per cluster) whenever a system is deleted. */
provideSystemDeletions(subscribe: (listener: AiSystemDeletedListener) => void): void;
```

Usage:

```ts
import { aiSystemScopeExtensionPoint } from "@checkstack/ai-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(aiSystemScopeExtensionPoint).register(/* scope: AiSystemScope */);
```

### `ai.tool`

Register a hand-authored AI tool (a curated composite beyond the tools projected automatically from contract `ai` metadata).

- Export: `aiToolExtensionPoint` from `@checkstack/ai-backend`
- Defined in: `core/ai-backend/src/extension-points.ts`
- Interface: `AiToolExtensionPoint`

Interface (`AiToolExtensionPoint`):

```ts
register<TInput, TOutput>(tool: RegisteredAiTool<TInput, TOutput>): void;
```

Usage:

```ts
import { aiToolExtensionPoint } from "@checkstack/ai-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(aiToolExtensionPoint).register(/* tool: RegisteredAiTool<TInput, TOutput> */);
```
