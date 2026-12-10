---
title: "Extension catalog: triage"
description: "Slots and extension points defined by the triage plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/triage-backend`, `@checkstack/triage-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `triage.wallLink.environmentPicker`

The environment picker of the create-wall-link dialog. The catalog fills it (it owns environments); with no filler the dialog shows no picker and the link covers every environment.

- Export: `WallLinkEnvironmentPickerSlot` from `@checkstack/triage-common`
- Defined in: `core/triage-common/src/slots.ts`
- Context: `WallLinkEnvironmentPickerProps`

Context (`WallLinkEnvironmentPickerProps`):

```ts
/** The picked environment id; `undefined` = all environments. */
value: string | undefined;
onChange: (environmentId: string | undefined) => void;
/** Id of the element labelling the control (accessibility). */
labelledBy?: string;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { WallLinkEnvironmentPickerSlot } from "@checkstack/triage-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(WallLinkEnvironmentPickerSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: WallLinkEnvironmentPickerProps
});
```

### `triage.wallLink.view`

Renders a non-Home wall link on the anonymous wall page, and supplies the dialog's target picker. The dashboards plugin fills it for `dashboard`.

- Export: `WallLinkViewSlot` from `@checkstack/triage-common`
- Defined in: `core/triage-common/src/slots.ts`
- Context: `WallLinkViewProps`
- Metadata: `WallLinkViewMetadata`

Context (`WallLinkViewProps`):

```ts
view: WallViewPayload;
/** When the data was last fetched successfully. */
lastUpdatedAt: Date | undefined;
/** Set when fresh data stopped arriving. */
pausedAt: Date | null;
```

Metadata (`WallLinkViewMetadata`):

```ts
/** The wall-link view this extension handles, e.g. `dashboard`. */
view: Exclude<WallLinkView, "home">;
/** Sentence-case label of the choice in the create dialog ("Dashboard"). */
label: string;
/** Sort position among the views (lower first). */
order?: number;
/** The create dialog's target picker for this view (a dashboard picker). */
TargetPicker: React.ComponentType<WallLinkTargetPickerProps>;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { WallLinkViewSlot } from "@checkstack/triage-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(WallLinkViewSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: WallLinkViewProps
  metadata: { /* WallLinkViewMetadata */ },
});
```

## Backend extension points

### `triage.issues`

Contribute a source of current issues to triage, read for all systems and gated per source.

- Export: `triageIssuesExtensionPoint` from `@checkstack/triage-backend`
- Defined in: `core/triage-backend/src/extension-points.ts`
- Interface: `TriageIssuesExtensionPoint`

Interface (`TriageIssuesExtensionPoint`):

```ts
register(source: TriageIssueSource): void;
```

Usage:

```ts
import { triageIssuesExtensionPoint } from "@checkstack/triage-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(triageIssuesExtensionPoint).register(/* source: TriageIssueSource */);
```

### `triage.scope`

Supply the system scope and directory triage uses to resolve which systems a principal sees.

- Export: `triageScopeExtensionPoint` from `@checkstack/triage-backend`
- Defined in: `core/triage-backend/src/extension-points.ts`
- Interface: `TriageScopeExtensionPoint`

Interface (`TriageScopeExtensionPoint`):

```ts
register(provider: TriageScopeProvider): void;
provideDirectory(directory: TriageSystemDirectory): void;
```

Usage:

```ts
import { triageScopeExtensionPoint } from "@checkstack/triage-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(triageScopeExtensionPoint).register(/* provider: TriageScopeProvider */);
```

### `triage.tasks`

Contribute a source of per-principal "My tasks" to triage.

- Export: `triageTasksExtensionPoint` from `@checkstack/triage-backend`
- Defined in: `core/triage-backend/src/extension-points.ts`
- Interface: `TriageTasksExtensionPoint`

Interface (`TriageTasksExtensionPoint`):

```ts
register(source: TriageTaskSource): void;
```

Usage:

```ts
import { triageTasksExtensionPoint } from "@checkstack/triage-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(triageTasksExtensionPoint).register(/* source: TriageTaskSource */);
```

### `triage.timeline`

Contribute per-system status strips (run history, maintenance windows) to the triage wall screen.

- Export: `triageTimelineExtensionPoint` from `@checkstack/triage-backend`
- Defined in: `core/triage-backend/src/extension-points.ts`
- Interface: `TriageTimelineExtensionPoint`

Interface (`TriageTimelineExtensionPoint`):

```ts
register(provider: TriageTimelineProvider): void;
```

Usage:

```ts
import { triageTimelineExtensionPoint } from "@checkstack/triage-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(triageTimelineExtensionPoint).register(/* provider: TriageTimelineProvider */);
```

### `triage.wallView`

Contribute a wall-screen view that triage can render and share through a wall link.

- Export: `triageWallViewExtensionPoint` from `@checkstack/triage-backend`
- Defined in: `core/triage-backend/src/extension-points.ts`
- Interface: `TriageWallViewExtensionPoint`

Interface (`TriageWallViewExtensionPoint`):

```ts
register(provider: TriageWallViewProvider): void;
```

Usage:

```ts
import { triageWallViewExtensionPoint } from "@checkstack/triage-backend";

// in createBackendPlugin({ register(env) { ... } })
env.getExtensionPoint(triageWallViewExtensionPoint).register(/* provider: TriageWallViewProvider */);
```
