---
title: "Extension catalog: triage"
description: "Slots and extension points defined by the triage plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/triage-backend`, `@checkstack/triage-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `triage.home.groupActions`

Extra actions of one system in Home's table, next to Acknowledge and Snooze in the EXPANDED row. A filler renders buttons (`size="sm"`) or nothing, and gates itself on its own contract (`useGatedMutation`). Mounted only for expanded rows, so it costs nothing for collapsed ones; keep it lean anyway (no per-row queries; see the performance rule on per-row slot fillers).

- Export: `TriageGroupActionsSlot` from `@checkstack/triage-common`
- Defined in: `core/triage-common/src/slots.ts`
- Context: `TriageGroupContext`

Context (`TriageGroupContext`):

```ts
/** The system's group as `triage.getIssues` returned it. The same object reference while the group is unchanged, so fillers re-render only when it does. */
group: TriageGroup;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TriageGroupActionsSlot } from "@checkstack/triage-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(TriageGroupActionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: TriageGroupContext
});
```

### `triage.home.groupDetail`

Extra content at the bottom of an EXPANDED row of Home's table, below the system's issue list (a runbook link, a recent deploy, an on-call name). A filler renders nothing when it has nothing to say. Mounted only for expanded rows.

- Export: `TriageGroupDetailSlot` from `@checkstack/triage-common`
- Defined in: `core/triage-common/src/slots.ts`
- Context: `TriageGroupContext`

Context (`TriageGroupContext`):

```ts
/** The system's group as `triage.getIssues` returned it. The same object reference while the group is unchanged, so fillers re-render only when it does. */
group: TriageGroup;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TriageGroupDetailSlot } from "@checkstack/triage-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(TriageGroupDetailSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: TriageGroupContext
});
```

### `triage.home.ownerAssign`

The "Assign" action next to "No owner" in Home's owner column. The catalog fills it (it owns ownership): a link to the system's ownership settings, rendered ONLY when the caller may manage that system. With no filler, or for a caller who may not manage the system, the row just says "No owner". Mounted for ownerless rows only; keep it lean (see the per-row slot rule).

- Export: `TriageOwnerAssignSlot` from `@checkstack/triage-common`
- Defined in: `core/triage-common/src/slots.ts`
- Context: `TriageOwnerAssignContext`

Context (`TriageOwnerAssignContext`):

```ts
systemId: string;
systemName: string;
/** Ids of EVERY system Home's table lists, sorted and referentially stable between renders. A filler that needs an access verdict resolves it ONCE over this list (`useResourceAccess({ resourceIds: visibleSystemIds })`): every row then shares one deduped query instead of one per row. */
visibleSystemIds: readonly string[];
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TriageOwnerAssignSlot } from "@checkstack/triage-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(TriageOwnerAssignSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: TriageOwnerAssignContext
});
```

### `triage.home.summary`

Extra items in the summary strip above Home's "Needs attention" table, after the Down / Degraded / Watch / Up counts. A filler renders one compact inline item (a count, a link) or nothing. The context only changes when the scope or the environment does.

- Export: `TriageSummarySlot` from `@checkstack/triage-common`
- Defined in: `core/triage-common/src/slots.ts`
- Context: `TriageSummaryContext`

Context (`TriageSummaryContext`):

```ts
/** The scope Home shows (Starred / My teams / All). */
scope: TriageScope;
/** The top bar's environment; `undefined` = every environment. */
environmentId: string | undefined;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TriageSummarySlot } from "@checkstack/triage-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(TriageSummarySlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: TriageSummaryContext
});
```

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

### `triage.homeCoverageGap`

Contribute a coverage gap to Home ("without owner", "without checks"). Registration is buffered, so load order does not matter.

- Export: `homeCoverageGapExtensionPoint` from `@checkstack/triage-backend`
- Defined in: `core/triage-backend/src/extension-points.ts`
- Interface: `TriageCoverageGapExtensionPoint`

Interface (`TriageCoverageGapExtensionPoint`):

```ts
registerCoverageGap(gap: TriageCoverageGap): void;
```

Usage:

```ts
import { homeCoverageGapExtensionPoint } from "@checkstack/triage-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(homeCoverageGapExtensionPoint).registerCoverageGap(/* gap: TriageCoverageGap */);
```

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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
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

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(triageWallViewExtensionPoint).register(/* provider: TriageWallViewProvider */);
```
