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

### `automation.entity-links`

Contribution point for showing entity references (artifact keys, run subjects) as named links on automation pages.

- Export: `AutomationEntityLinkSlot` from `@checkstack/automation-common`
- Defined in: `core/automation-common/src/entity-link-slot.ts`
- Context: `undefined`
- Metadata: `AutomationEntityLinkMetadata`

Metadata (`AutomationEntityLinkMetadata`):

```ts
buildLinkResolvers: (ctx: AutomationOptionsResolverContext) => Partial<Record<EntityRefKind, AutomationEntityLinkResolver>>;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { AutomationEntityLinkSlot } from "@checkstack/automation-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(AutomationEntityLinkSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* AutomationEntityLinkMetadata */ },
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
/** Register an action built with `defineAction`. */
register(definition: DefinedAction): void;
```

Usage:

```ts
import { automationActionExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationActionExtensionPoint).register(/* definition: DefinedAction */);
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationHealthStateExtensionPoint).register(/* provider: AutomationHealthStateProvider */);
```

### `automation.outcome`

Register an outcome trigger / condition over a target of systems.

- Export: `automationOutcomeExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/extension-points.ts`
- Interface: `AutomationOutcomeExtensionPoint`

Interface (`AutomationOutcomeExtensionPoint`):

```ts
/** Register an outcome built with `defineOutcome`. */
register(outcome: DefinedOutcome): void;
```

Usage:

```ts
import { automationOutcomeExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationOutcomeExtensionPoint).register(/* outcome: DefinedOutcome */);
```

### `automation.targetProvider`

Register the provider of one automation target dimension.

- Export: `automationTargetProviderExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/extension-points.ts`
- Interface: `AutomationTargetProviderExtensionPoint`

Interface (`AutomationTargetProviderExtensionPoint`):

```ts
register(provider: AutomationTargetProvider): void;
/** Report that the systems some ids of a dimension select changed (a system joined / left a group, an environment link changed, a team's grants changed, a system was created / deleted). Call it AFTER the write commits; outcome triggers with behavior `first` / `all` re-evaluate so their latches follow membership. Cluster-wide and evaluated once (work-queue hook). Safe to call before automation is ready: the change is buffered until then. */
membershipChanged(change: TargetMembershipChanged): Promise<void>;
```

Usage:

```ts
import { automationTargetProviderExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationTargetProviderExtensionPoint).register(/* provider: AutomationTargetProvider */);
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationTemplateExtensionPoint).register(/* template: AutomationTemplateInput */);
```

### `automation.trigger`

Register an automation trigger, an entry point that fires automations when its underlying event arrives.

- Export: `automationTriggerExtensionPoint` from `@checkstack/automation-backend`
- Defined in: `core/automation-backend/src/extension-points.ts`
- Interface: `AutomationTriggerExtensionPoint`

Interface (`AutomationTriggerExtensionPoint`):

```ts
/** Register a trigger built with `defineTrigger`. */
register(definition: DefinedTrigger): void;
```

Usage:

```ts
import { automationTriggerExtensionPoint } from "@checkstack/automation-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(automationTriggerExtensionPoint).register(/* definition: DefinedTrigger */);
```
