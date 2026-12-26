---
title: "Extension catalog: triage"
description: "Slots and extension points defined by the triage plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/triage-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `triage.home.group-actions`

Extra actions of one system in Home's table, next to Acknowledge and Remind me later in the EXPANDED row. A filler renders buttons (`size="sm"`) or nothing, and gates itself on its own contract (`useGatedMutation`). Mounted only for expanded rows, so it costs nothing for collapsed ones; keep it lean anyway (no per-row queries; see the performance rule on per-row slot fillers).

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
import { extensionScope } from "@checkstack/frontend-api";
import { TriageGroupActionsSlot } from "@checkstack/triage-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TriageGroupActionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: TriageGroupContext
});
```

### `triage.home.group-detail`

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
import { extensionScope } from "@checkstack/frontend-api";
import { TriageGroupDetailSlot } from "@checkstack/triage-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TriageGroupDetailSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: TriageGroupContext
});
```

### `triage.home.no-systems`

What Home shows in place of the verdict before the first system exists. The catalog fills it (it owns systems) with one card that says how to start, or whom to ask for somebody who may not add systems. With no filler Home says in one line that there are no systems yet.

- Export: `TriageNoSystemsSlot` from `@checkstack/triage-common`
- Defined in: `core/triage-common/src/slots.ts`

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { TriageNoSystemsSlot } from "@checkstack/triage-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TriageNoSystemsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
});
```

### `triage.home.owner-assign`

The "Assign" action next to "No owning team" in Home's owner column. The catalog fills it (it owns ownership): a link to the system's ownership settings, rendered ONLY when the caller may manage that system. With no filler, or for a caller who may not manage the system, the row just says "No owning team". Mounted for ownerless rows only; keep it lean (see the per-row slot rule).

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
import { extensionScope } from "@checkstack/frontend-api";
import { TriageOwnerAssignSlot } from "@checkstack/triage-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TriageOwnerAssignSlot, {
  id: "<what-it-adds>",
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
import { extensionScope } from "@checkstack/frontend-api";
import { TriageSummarySlot } from "@checkstack/triage-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TriageSummarySlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: TriageSummaryContext
});
```

### `triage.wall-link.environment-picker`

The environment picker of the create-wall-link dialog. The catalog fills it (it owns environments); with no filler the dialog shows no picker and the link covers every environment.

- Export: `WallLinkEnvironmentPickerSlot` from `@checkstack/triage-common`
- Defined in: `core/triage-common/src/slots.ts`
- Context: `WallLinkEnvironmentPickerProps`

Context (`WallLinkEnvironmentPickerProps`):

```ts
/** The picked environment id; `null` = all environments. */
value: string | null;
onChange: (environmentId: string | null) => void;
/** Id of the element labeling the control (accessibility). */
labelledBy?: string;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { WallLinkEnvironmentPickerSlot } from "@checkstack/triage-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(WallLinkEnvironmentPickerSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: WallLinkEnvironmentPickerProps
});
```

### `triage.wall-link.view`

Renders a non-Home wall link on the anonymous wall page, and supplies the dialog's target picker and the target's name. The dashboards plugin fills it for `dashboard`.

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

Metadata (`WallLinkViewMetadata`, extends SlotOrdering):

```ts
/** The wall-link view this extension handles: the qualified id, e.g. `dashboards.dashboard`. */
viewId: WallLinkView;
/** Sentence-case label of the choice in the create dialog ("Dashboard"). */
label: Text;
/** The scope a link to the picked target freezes (a dashboard view returns `{ kind: "dashboard", dashboardId }`). The view owns its scope's shape; triage only stores it and hands it back to the view's backend provider. */
scopeOf: (args: { targetId: string }) => WallLinkScope;
/** The target a stored scope of this view points at (the inverse of `scopeOf`), so the manager list can name it ("Dashboard: Ops"). `undefined` when the scope is not this view's. */
targetIdOf: (args: { scope: WallLinkScope }) => string | undefined;
/** The name of a stored target, for the list of wall links ("Production overview"). It renders text only, and says so in words when the reader may not see the target or it is gone. */
TargetName: React.ComponentType<{ targetId: string }>;
/** The create dialog's target picker for this view (a dashboard picker). */
TargetPicker: React.ComponentType<WallLinkTargetPickerProps>;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { WallLinkViewSlot } from "@checkstack/triage-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(WallLinkViewSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: WallLinkViewProps
  metadata: { viewId, label, scopeOf, targetIdOf, TargetName, TargetPicker }, // required fields of WallLinkViewMetadata
});
```
