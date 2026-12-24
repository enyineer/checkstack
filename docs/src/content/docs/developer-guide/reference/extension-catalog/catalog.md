---
title: "Extension catalog: catalog"
description: "Slots and extension points defined by the catalog plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/catalog-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `catalog.browse-data-boundary`

Wrap the catalog browse page in a provider that loads your data for all its rows in one request, so what you add per row fetches nothing itself.

- Export: `CatalogBrowseDataBoundarySlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/slots.ts`
- Context: `CatalogBrowseDataBoundarySlotContext`

Context (`CatalogBrowseDataBoundarySlotContext`):

```ts
systemIds: string[];
groupIds: string[];
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { CatalogBrowseDataBoundarySlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(CatalogBrowseDataBoundarySlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: CatalogBrowseDataBoundarySlotContext
});
```

### `catalog.browse-health`

Report the health of all systems on the catalog browse page at once, for its status chips, group counts and health filter.

- Export: `CatalogBrowseHealthSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/slots.ts`
- Context: `CatalogBrowseHealthSlotContext`

Context (`CatalogBrowseHealthSlotContext`):

```ts
systemIds: string[];
onStatuses: (statuses: CatalogHealthStatuses) => void;
/** Optional: the filler reports whether its bulk health fetch is still loading. A consumer can use this to show a per-row loading placeholder in a health column until the statuses arrive, instead of the badges popping in onto an empty cell. Omitted-safe: consumers that only need the resolved statuses can ignore it, and a filler that does not report it just never signals loading. */
onLoading?: (loading: boolean) => void;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { CatalogBrowseHealthSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(CatalogBrowseHealthSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: CatalogBrowseHealthSlotContext
});
```

### `catalog.group-row`

A per-row cell of the groups table.

- Export: `CatalogGroupRowSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/slots.ts`
- Context: `{ groupId: string; groupName: string; /** Every group id currently visible in the table (stable between renders). */ visibleGroupIds: string[]; }`

Context:

```ts
groupId: string;
groupName: string;
/** Every group id currently visible in the table (stable between renders). */
visibleGroupIds: string[];
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { CatalogGroupRowSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(CatalogGroupRowSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: the context type above
});
```

### `catalog.system-actions`

Slot for adding actions to the catalog system configuration page. Extensions receive the system ID and name.

- Export: `CatalogSystemActionsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/slots.ts`
- Context: `{ systemId: string; systemName: string; /** * Every system id currently visible in this row's list. Lets a filler * bulk-fetch per-system data for the whole visible set in one deduped request * rather than an N+1 fan-out. On a single-system surface this is `[systemId]`. */ visibleSystemIds: string[]; }`

Context:

```ts
systemId: string;
systemName: string;
/** Every system id currently visible in this row's list. Lets a filler bulk-fetch per-system data for the whole visible set in one deduped request rather than an N+1 fan-out. On a single-system surface this is `[systemId]`. */
visibleSystemIds: string[];
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { CatalogSystemActionsSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(CatalogSystemActionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: the context type above
});
```

### `catalog.system-actions-menu`

Header overflow actions and banner primary candidates ("Declare incident", "Open INC-208", "New health check", ...). Headless: the page renders the menu from the metadata, the component is not mounted.

- Export: `SystemActionsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/system-tabs.ts`
- Context: `{ system: System }`
- Metadata: `SystemActionMetadata`

Context:

```ts
system: System;
```

Metadata (`SystemActionMetadata`, extends SlotOrdering):

```ts
/** "menu" = header overflow item; "primary" = banner primary candidate. */
placement: "menu" | "primary";
/** `placement: "primary"` only: which candidate the banner shows when several are visible. The HIGHEST `precedence` wins (default 0). Menu items sort by `order` (ascending, inside their group). */
precedence?: number;
group?: "respond" | "monitor" | "manage" | "danger";
useAction: (input: { system: System; situation: SystemSituation | undefined; }) => SystemActionState;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SystemActionsSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SystemActionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: { system: System }
  metadata: { placement, useAction }, // required fields of SystemActionMetadata
});
```

### `catalog.system-bulk-actions`

Slot for adding BULK actions to the catalog systems management list, rendered in the multi-select action bar. Extensions receive the currently-selected systems and an `onDone` callback to clear the selection after a successful bulk operation. Mirrors `CatalogSystemActionsSlot` but for many systems at once (e.g. "Scope selected systems to a team"). Catalog gains no dependency on the filler.

- Export: `CatalogSystemBulkActionsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/slots.ts`
- Context: `{ systems: Array<{ id: string; name: string }>; onDone: () => void; }`

Context:

```ts
systems: Array<{ id: string; name: string }>;
onDone: () => void;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { CatalogSystemBulkActionsSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(CatalogSystemBulkActionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: { systems: Array<{ id: string; name: string }>; onDone: () => void; }
});
```

### `catalog.system-overview-cards`

Overview summary cards (heartbeat strips, SLO rulers, compact open-incident lists). A card renders nothing when it has nothing to say.

- Export: `SystemOverviewCardsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/system-tabs.ts`
- Context: `SystemOverviewCardContext`
- Metadata: `SystemOverviewCardMetadata`

Context (`SystemOverviewCardContext`):

```ts
system: System;
environmentId: string | null;
/** Href of the owning tab, for the card header link. */
tabHref: string;
/** Optional. Report initial loading, tagged with the card's extension id (`sourceId`): the Overview reveals its cards together, so a card that says it is loading is waited for. A card that never calls this counts as settled as soon as it renders something. */
onLoadingChange: (sourceId: string, loading: boolean) => void;
```

Metadata (`SystemOverviewCardMetadata`, extends SlotOrdering):

```ts
/** The tab the card summarizes (its header links there). */
tabId: SystemTabId;
width: "full" | "half";
/** Read gate of the card, usually `{ procedure }` of the query it renders. A team grant on the SYSTEM also opens it (see `useHubReadAccess`). */
gate?: Gate;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SystemOverviewCardsSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SystemOverviewCardsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: SystemOverviewCardContext
  metadata: { tabId, width }, // required fields of SystemOverviewCardMetadata
});
```

### `catalog.system-rail-sections`

Extra right-rail sections (e.g. a future on-call integration).

- Export: `SystemRailSectionsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/system-tabs.ts`
- Context: `{ system: System; situation: SystemSituation | undefined }`
- Metadata: `SlotOrdering & SlotHeading`

Context:

```ts
system: System;
situation: SystemSituation | undefined;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SystemRailSectionsSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SystemRailSectionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: { system: System; situation: SystemSituation | undefined }
  metadata: { title }, // required fields of SlotOrdering & SlotHeading
});
```

### `catalog.system-settings-sections`

Sections of the hub's Settings tab (ownership and access, assistant memory, notification follows, GitOps provenance, ...).

- Export: `SystemSettingsSectionsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/system-tabs.ts`
- Context: `SystemSettingsSectionContext`
- Metadata: `SlotOrdering & SlotHeading & { gate?: Gate }`

Context (`SystemSettingsSectionContext`):

```ts
system: System;
canManageSystem: boolean;
isGitOpsLocked: boolean;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SystemSettingsSectionsSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SystemSettingsSectionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: SystemSettingsSectionContext
  metadata: { title }, // required fields of SlotOrdering & SlotHeading & { gate?: Gate }
});
```

### `catalog.system-state-badges`

Slot for displaying system state badges. Plugins use this to contribute state indicators (e.g., health status, maintenance status). Extensions receive the system and should render badge components.

- Export: `SystemStateBadgesSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/slots.ts`
- Context: `{ system: System; /** * The system's ONE resolved status (the worst of its issue verdict and its * measured health), when the surface already has it (the Systems list). A * filler that reports a status (the health badge) shows this instead of its * own single input, so the badge never contradicts the Status column. * Omitted on surfaces that do not resolve a status; a filler then falls * back to its own data. Keep it a primitive: the slot's `contextKey` lets * rows bail out of re-rendering. */ resolvedStatus?: StatusKind; /** * The surface already shows the system's status in a column of its own (the * Systems table), so a filler that only repeats that status (the health * badge) renders nothing; it still shows hints that add information. */ statusShown?: boolean; }`

Context:

```ts
system: System;
/** The system's ONE resolved status (the worst of its issue verdict and its measured health), when the surface already has it (the Systems list). A filler that reports a status (the health badge) shows this instead of its own single input, so the badge never contradicts the Status column. Omitted on surfaces that do not resolve a status; a filler then falls back to its own data. Keep it a primitive: the slot's `contextKey` lets rows bail out of re-rendering. */
resolvedStatus?: StatusKind;
/** The surface already shows the system's status in a column of its own (the Systems table), so a filler that only repeats that status (the health badge) renders nothing; it still shows hints that add information. */
statusShown?: boolean;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SystemStateBadgesSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SystemStateBadgesSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: the context type above
});
```

### `catalog.system-tab-sections`

A section a second plugin adds to another plugin's (or a container) tab.

- Export: `SystemTabSectionsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/system-tabs.ts`
- Context: `SystemTabContext`
- Metadata: `SystemTabSectionMetadata`

Context (`SystemTabContext`):

```ts
system: System;
situation: SystemSituation | undefined;
environmentId: string | null;
canManageSystem: boolean;
/** Remaining path after the tab segment (e.g. a check id); null = none. */
subPath: string | null;
```

Metadata (`SystemTabSectionMetadata`, extends SlotOrdering, Partial<SlotHeading>):

```ts
/** The tab the section renders in (a well-known id or another plugin's). */
tabId: SystemTabId;
gate?: Gate;
/** Same contract as `useTabState`; counts are summed into the tab badge. */
useSectionState: (input: SystemTabStateInput) => SystemTabState;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SystemTabSectionsSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SystemTabSectionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: SystemTabContext
  metadata: { tabId, useSectionState }, // required fields of SystemTabSectionMetadata
});
```

### `catalog.system-tabs`

One tab of the system hub: the component is the tab body.

- Export: `SystemTabsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/system-tabs.ts`
- Context: `SystemTabContext`
- Metadata: `SystemTabMetadata`

Context (`SystemTabContext`):

```ts
system: System;
situation: SystemSituation | undefined;
environmentId: string | null;
canManageSystem: boolean;
/** Remaining path after the tab segment (e.g. a check id); null = none. */
subPath: string | null;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SystemTabsSlot } from "@checkstack/catalog-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SystemTabsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: SystemTabContext
  metadata: { id, label, emptyState, useTabState }, // required fields of SystemTabMetadata
});
```
