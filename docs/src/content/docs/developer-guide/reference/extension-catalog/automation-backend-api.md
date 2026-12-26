---
title: "Extension catalog: automation-backend-api"
description: "Slots and extension points defined by the automation-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/automation-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `automation.action`

Register an automation action, callable work the automation editor offers to operators.

- Export: `automationActionExtensionPoint` from `@checkstack/automation-backend-api`
- Defined in: `core/automation-backend-api/src/extension-points.ts`
- Interface: `AutomationActionExtensionPoint`

Interface (`AutomationActionExtensionPoint`):

```ts
/** Register an action built with `defineAction`. */
register(definition: DefinedAction): void;
```

Usage:

```ts
import { automationActionExtensionPoint } from "@checkstack/automation-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationActionExtensionPoint).register(definition); // definition: DefinedAction
```

### `automation.artifactType`

Register an artifact type, a typed payload that automation actions produce and consume.

- Export: `automationArtifactTypeExtensionPoint` from `@checkstack/automation-backend-api`
- Defined in: `core/automation-backend-api/src/extension-points.ts`
- Interface: `AutomationArtifactTypeExtensionPoint`

Interface (`AutomationArtifactTypeExtensionPoint`):

```ts
register<T>(definition: ArtifactTypeDefinition<T>): void;
```

Usage:

```ts
import { automationArtifactTypeExtensionPoint } from "@checkstack/automation-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationArtifactTypeExtensionPoint).register(definition); // definition: ArtifactTypeDefinition<T>
```

### `automation.entity`

Define reactive entity kinds and subscribe to entity changes, the typed path to the automation engine's reactive state.

- Export: `entityExtensionPoint` from `@checkstack/automation-backend-api`
- Defined in: `core/automation-backend-api/src/entity/extension-point.ts`
- Interface: `EntityExtensionPoint`

Interface (`EntityExtensionPoint`):

```ts
defineEntity: DefineEntity;
declareNonReactiveState: DeclareNonReactiveState;
onEntityChanged: OnEntityChanged;
```

Usage:

```ts
import { entityExtensionPoint } from "@checkstack/automation-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
const point = env.getExtensionPoint(entityExtensionPoint);
// read the interface above for what to call on it
```

### `automation.filter`

Register a pure template filter usable in automation templates and conditions.

- Export: `automationFilterExtensionPoint` from `@checkstack/automation-backend-api`
- Defined in: `core/automation-backend-api/src/extension-points.ts`
- Interface: `AutomationFilterExtensionPoint`

Interface (`AutomationFilterExtensionPoint`):

```ts
register(definition: FilterDefinition): void;
```

Usage:

```ts
import { automationFilterExtensionPoint } from "@checkstack/automation-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationFilterExtensionPoint).register(definition); // definition: FilterDefinition
```

### `automation.outcome`

Register an outcome trigger / condition over a target of systems.

- Export: `automationOutcomeExtensionPoint` from `@checkstack/automation-backend-api`
- Defined in: `core/automation-backend-api/src/extension-points.ts`
- Interface: `AutomationOutcomeExtensionPoint`

Interface (`AutomationOutcomeExtensionPoint`):

```ts
/** Register an outcome built with `defineOutcome`. */
register(outcome: DefinedOutcome): void;
```

Usage:

```ts
import { automationOutcomeExtensionPoint } from "@checkstack/automation-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationOutcomeExtensionPoint).register(outcome); // outcome: DefinedOutcome
```

### `automation.targetProvider`

Register the provider of one automation target dimension.

- Export: `automationTargetProviderExtensionPoint` from `@checkstack/automation-backend-api`
- Defined in: `core/automation-backend-api/src/extension-points.ts`
- Interface: `AutomationTargetProviderExtensionPoint`

Interface (`AutomationTargetProviderExtensionPoint`):

```ts
register(provider: AutomationTargetProvider): void;
/** Report that the systems some ids of a dimension select changed (a system joined / left a group, an environment link changed, a team's grants changed, a system was created / deleted). Call it AFTER the write commits; outcome triggers with behavior `first` / `all` re-evaluate so their latches follow membership. Cluster-wide and evaluated once (work-queue hook). Safe to call before automation is ready: the change is buffered until then. */
membershipChanged(change: TargetMembershipChanged): Promise<void>;
```

Usage:

```ts
import { automationTargetProviderExtensionPoint } from "@checkstack/automation-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationTargetProviderExtensionPoint).register(provider); // provider: AutomationTargetProvider
```

### `automation.template`

Register a curated example-automation template operators can start from.

- Export: `automationTemplateExtensionPoint` from `@checkstack/automation-backend-api`
- Defined in: `core/automation-backend-api/src/extension-points.ts`
- Interface: `AutomationTemplateExtensionPoint`

Interface (`AutomationTemplateExtensionPoint`):

```ts
register(template: AutomationTemplateInput): void;
```

Usage:

```ts
import { automationTemplateExtensionPoint } from "@checkstack/automation-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationTemplateExtensionPoint).register(template); // template: AutomationTemplateInput
```

### `automation.trigger`

Register an automation trigger, an entry point that fires automations when its underlying event arrives.

- Export: `automationTriggerExtensionPoint` from `@checkstack/automation-backend-api`
- Defined in: `core/automation-backend-api/src/extension-points.ts`
- Interface: `AutomationTriggerExtensionPoint`

Interface (`AutomationTriggerExtensionPoint`):

```ts
/** Register a trigger built with `defineTrigger`. */
register(definition: DefinedTrigger): void;
```

Usage:

```ts
import { automationTriggerExtensionPoint } from "@checkstack/automation-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationTriggerExtensionPoint).register(definition); // definition: DefinedTrigger
```
