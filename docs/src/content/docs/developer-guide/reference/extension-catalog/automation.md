---
title: "Extension catalog: automation"
description: "Slots and extension points defined by the automation plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/automation-backend`, `@checkstack/automation-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `automation.editor.options-resolvers`

Contribution point for automation-editor dropdowns over DOMAIN entities.

- Export: `AutomationOptionsResolverSlot` from `@checkstack/automation-common`
- Defined in: `core/automation-common/src/options-resolver-slot.ts`
- Context: `undefined`
- Metadata: `AutomationOptionsResolverMetadata`

Metadata (`AutomationOptionsResolverMetadata`):

```ts
/** Builds the `x-options-resolver`-name -> resolver map. Names are global and owned by the contributing plugin (e.g. `catalog.systems`); action and trigger config schemas reference them by name. */
buildResolvers: (ctx: AutomationOptionsResolverContext) => Record<string, AutomationOptionsResolver>;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(AutomationOptionsResolverSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* AutomationOptionsResolverMetadata */ },
});
```

## Backend extension points

### `automation.action`

Register an automation action, callable work the automation editor offers to operators.

- Export: `automationActionExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/extension-points.ts`
- Interface: `AutomationActionExtensionPoint`

Interface (`AutomationActionExtensionPoint`):

```ts
register<TConfig, TArtifact = unknown>(definition: ActionDefinition<TConfig, TArtifact>): void;
```

Usage:

```ts
import { automationActionExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(automationActionExtensionPoint).register(/* definition: ActionDefinition<TConfig, TArtifact> */);
```

### `automation.artifactType`

Register an artifact type, a typed payload that automation actions produce and consume.

- Export: `automationArtifactTypeExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/extension-points.ts`
- Interface: `AutomationArtifactTypeExtensionPoint`

Interface (`AutomationArtifactTypeExtensionPoint`):

```ts
register<T>(definition: ArtifactTypeDefinition<T>): void;
```

Usage:

```ts
import { automationArtifactTypeExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(automationArtifactTypeExtensionPoint).register(/* definition: ArtifactTypeDefinition<T> */);
```

### `automation.entity`

Define reactive entity kinds and subscribe to entity changes, the typed path to the automation engine's reactive state.

- Export: `entityExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/entity/extension-point.ts`
- Interface: `EntityExtensionPoint`

Interface (`EntityExtensionPoint`):

```ts
defineEntity: DefineEntity;
declareNonReactiveState: DeclareNonReactiveState;
onEntityChanged: OnEntityChanged;
```

Usage:

```ts
import { entityExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { ... } })
const point = env.getExtensionPoint(entityExtensionPoint);
// read the interface above for what to call on it
```

### `automation.filter`

Register a pure template filter usable in automation templates and conditions.

- Export: `automationFilterExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/extension-points.ts`
- Interface: `AutomationFilterExtensionPoint`

Interface (`AutomationFilterExtensionPoint`):

```ts
register(definition: FilterDefinition): void;
```

Usage:

```ts
import { automationFilterExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(automationFilterExtensionPoint).register(/* definition: FilterDefinition */);
```

### `automation.healthState`

Supply the live health state that the automation sensing layer reads, so automation-backend needs no health-check import.

- Export: `automationHealthStateExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/health-state-provider.ts`
- Interface: `AutomationHealthStateExtensionPoint`

Interface (`AutomationHealthStateExtensionPoint`):

```ts
register(provider: AutomationHealthStateProvider): void;
```

Usage:

```ts
import { automationHealthStateExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(automationHealthStateExtensionPoint).register(/* provider: AutomationHealthStateProvider */);
```

### `automation.template`

Register a curated example-automation template operators can start from.

- Export: `automationTemplateExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/extension-points.ts`
- Interface: `AutomationTemplateExtensionPoint`

Interface (`AutomationTemplateExtensionPoint`):

```ts
register(template: AutomationTemplateInput): void;
```

Usage:

```ts
import { automationTemplateExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(automationTemplateExtensionPoint).register(/* template: AutomationTemplateInput */);
```

### `automation.trigger`

Register an automation trigger, an entry point that fires automations when its underlying event arrives.

- Export: `automationTriggerExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/extension-points.ts`
- Interface: `AutomationTriggerExtensionPoint`

Interface (`AutomationTriggerExtensionPoint`):

```ts
register<TPayload, TConfig = void>(definition: TriggerDefinition<TPayload, TConfig>): void;
```

Usage:

```ts
import { automationTriggerExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(automationTriggerExtensionPoint).register(/* definition: TriggerDefinition<TPayload, TConfig> */);
```
