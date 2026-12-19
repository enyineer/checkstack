---
title: "Extension catalog: ai-backend-api"
description: "Slots and extension points defined by the ai-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/ai-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `ai.guidance`

Contribute a domain guidance section (how to use a plugin's AI tools well) to the chat prompt, MCP instructions and `ai.getGuidance`.

- Export: `aiGuidanceExtensionPoint` from `@checkstack/ai-backend-api`
- Defined in: `core/ai-backend-api/src/extension-points.ts`
- Interface: `AiGuidanceExtensionPoint`

Interface (`AiGuidanceExtensionPoint`):

```ts
register(section: AiGuidanceSection): void;
```

Usage:

```ts
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(aiGuidanceExtensionPoint).register(/* section: AiGuidanceSection */);
```

### `ai.scriptContext`

Contribute a script context (where a script lives, with its SDK module, env table and starter) so the AI assistant can ground and test scripts for it.

- Export: `aiScriptContextExtensionPoint` from `@checkstack/ai-backend-api`
- Defined in: `core/ai-backend-api/src/extension-points.ts`
- Interface: `AiScriptContextExtensionPoint`

Interface (`AiScriptContextExtensionPoint`):

```ts
register(args: { context: ScriptContextDefinition }): void;
```

Usage:

```ts
import { aiScriptContextExtensionPoint } from "@checkstack/ai-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(aiScriptContextExtensionPoint).register(/* args: { context: ScriptContextDefinition } */);
```

### `ai.skill`

Contribute a builtin AI skill, a reusable prompt template shown in the chat skill picker.

- Export: `aiSkillExtensionPoint` from `@checkstack/ai-backend-api`
- Defined in: `core/ai-backend-api/src/extension-points.ts`
- Interface: `AiSkillExtensionPoint`

Interface (`AiSkillExtensionPoint`):

```ts
register(skill: AiSkillDefinitionInput): void;
```

Usage:

```ts
import { aiSkillExtensionPoint } from "@checkstack/ai-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(aiSkillExtensionPoint).register(/* skill: AiSkillDefinitionInput */);
```

### `ai.systemScope`

Supply the access rules that gate acting on a scope kind (a catalog system), and the system deletions that remove its memories, so scoped AI memories can be authorized and cleaned up without ai-backend importing the catalog. Each scope kind has ONE owning plugin; a second claim throws.

- Export: `aiSystemScopeExtensionPoint` from `@checkstack/ai-backend-api`
- Defined in: `core/ai-backend-api/src/extension-points.ts`
- Interface: `AiSystemScopeExtensionPoint`

Interface (`AiSystemScopeExtensionPoint`):

```ts
/** Contribute the access rules per scope kind (`system` today). A kind has exactly ONE owning plugin: a second plugin claiming the same kind throws, naming both. */
register(args: { scopes: Readonly<Record<string, AiScopeRules>> }): void;
```

Usage:

```ts
import { aiSystemScopeExtensionPoint } from "@checkstack/ai-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(aiSystemScopeExtensionPoint).register(/* args: { scopes: Readonly<Record<string, AiScopeRules>> } */);
```

### `ai.tool`

Register a hand-authored AI tool (a curated composite beyond the tools projected automatically from contract `ai` metadata).

- Export: `aiToolExtensionPoint` from `@checkstack/ai-backend-api`
- Defined in: `core/ai-backend-api/src/extension-points.ts`
- Interface: `AiToolExtensionPoint`

Interface (`AiToolExtensionPoint`):

```ts
register<TInput, TOutput>(args: { tool: RegisteredAiTool<TInput, TOutput>; /** * Extra dotted names that keep resolving to this tool, for example the * tool's name before a rename (tool names are persisted in memories, skills * and conversations). */ aliases?: readonly string[]; }): void;
```

Usage:

```ts
import { aiToolExtensionPoint } from "@checkstack/ai-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(aiToolExtensionPoint).register(/* see the signature above */);
```
