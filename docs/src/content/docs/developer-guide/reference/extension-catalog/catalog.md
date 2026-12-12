---
title: "Extension catalog: catalog"
description: "Slots and extension points defined by the catalog plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/catalog-backend`, `@checkstack/catalog-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `plugin.catalog.browse-data-boundary`

Optional platform contract for eliminating the catalog browse view's per-row N+1 fetches WITHOUT coupling catalog to any data provider.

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
import { createSlotExtension } from "@checkstack/frontend-api";
import { CatalogBrowseDataBoundarySlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(CatalogBrowseDataBoundarySlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: CatalogBrowseDataBoundarySlotContext
});
```

### `plugin.catalog.browse-health`

Optional platform contract for surfacing bulk system-health data inline on the catalog browse view WITHOUT coupling catalog to any health provider.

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
import { createSlotExtension } from "@checkstack/frontend-api";
import { CatalogBrowseHealthSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(CatalogBrowseHealthSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: CatalogBrowseHealthSlotContext
});
```

### `plugin.catalog.system-actions`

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
import { createSlotExtension } from "@checkstack/frontend-api";
import { CatalogSystemActionsSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(CatalogSystemActionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: the context type above
});
```

### `plugin.catalog.system-actions-menu`

Header overflow actions and banner primary candidates ("Declare incident", "Open INC-208", "Add health check", ...). Headless: the page renders the menu from the metadata, the component is not mounted.

- Export: `SystemActionsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/system-tabs.ts`
- Context: `{ system: System }`
- Metadata: `SystemActionMetadata`

Context:

```ts
system: System;
```

Metadata (`SystemActionMetadata`):

```ts
/** "menu" = header overflow item; "primary" = banner primary candidate. */
placement: "menu" | "primary";
/** Higher wins for primary; ascending order for menu items. */
priority: number;
group?: "respond" | "monitor" | "manage" | "danger";
useAction: (input: { system: System; situation: SystemSituation | undefined; }) => SystemActionState;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SystemActionsSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SystemActionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: { system: System }
  metadata: { /* SystemActionMetadata */ },
});
```

### `plugin.catalog.system-bulk-actions`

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
import { createSlotExtension } from "@checkstack/frontend-api";
import { CatalogSystemBulkActionsSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(CatalogSystemBulkActionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: { systems: Array<{ id: string; name: string }>; onDone: () => void; }
});
```

### `plugin.catalog.system-overview-cards`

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
/** Report initial loading, tagged with a stable `sourceId`; the Overview reveals its cards together once every card has settled. */
onLoadingChange: (sourceId: string, loading: boolean) => void;
```

Metadata (`SystemOverviewCardMetadata`):

```ts
/** The tab the card summarises (its header links there). */
tabId: SystemTabId;
order: number;
width: "full" | "half";
/** Read gate of the card, usually `{ procedure }` of the query it renders. A team grant on the SYSTEM also opens it (see `useHubReadAccess`). */
readGate?: Gate;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SystemOverviewCardsSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SystemOverviewCardsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: SystemOverviewCardContext
  metadata: { /* SystemOverviewCardMetadata */ },
});
```

### `plugin.catalog.system-rail-sections`

Extra right-rail sections (e.g. a future on-call integration).

- Export: `SystemRailSectionsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/system-tabs.ts`
- Context: `{ system: System; situation: SystemSituation | undefined }`
- Metadata: `{ order: number; title: string }`

Context:

```ts
system: System;
situation: SystemSituation | undefined;
```

Metadata:

```ts
order: number;
title: string;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SystemRailSectionsSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SystemRailSectionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: { system: System; situation: SystemSituation | undefined }
  metadata: { /* { order: number; title: string } */ },
});
```

### `plugin.catalog.system-settings-sections`

Sections of the hub's Settings tab (ownership and access, assistant memory, notification follows, GitOps provenance, ...).

- Export: `SystemSettingsSectionsSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/system-tabs.ts`
- Context: `SystemSettingsSectionContext`
- Metadata: `{ order: number; title: string; readGate?: Gate }`

Context (`SystemSettingsSectionContext`):

```ts
system: System;
canManageSystem: boolean;
isGitOpsLocked: boolean;
```

Metadata:

```ts
order: number;
title: string;
readGate?: Gate;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SystemSettingsSectionsSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SystemSettingsSectionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: SystemSettingsSectionContext
  metadata: { /* { order: number; title: string; readGate?: Gate } */ },
});
```

### `plugin.catalog.system-state-badges`

Slot for displaying system state badges. Plugins use this to contribute state indicators (e.g., health status, maintenance status). Extensions receive the system and should render badge components.

- Export: `SystemStateBadgesSlot` from `@checkstack/catalog-common`
- Defined in: `core/catalog-common/src/slots.ts`
- Context: `{ system: System; /** * The system's ONE resolved status (the worst of its issue verdict and its * measured health), when the surface already has it (the Systems list). A * filler that reports a status (the health badge) shows this instead of its * own single input, so the badge never contradicts the Status column. * Omitted on surfaces that do not resolve a status; a filler then falls * back to its own data. Keep it a primitive: the slot's `contextKey` lets * rows bail out of re-rendering. */ resolvedStatus?: StatusKind; }`

Context:

```ts
system: System;
/** The system's ONE resolved status (the worst of its issue verdict and its measured health), when the surface already has it (the Systems list). A filler that reports a status (the health badge) shows this instead of its own single input, so the badge never contradicts the Status column. Omitted on surfaces that do not resolve a status; a filler then falls back to its own data. Keep it a primitive: the slot's `contextKey` lets rows bail out of re-rendering. */
resolvedStatus?: StatusKind;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SystemStateBadgesSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SystemStateBadgesSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: the context type above
});
```

### `plugin.catalog.system-tab-sections`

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

Metadata (`SystemTabSectionMetadata`):

```ts
/** The tab the section renders in (a well-known id or another plugin's). */
tabId: SystemTabId;
order: number;
title?: string;
readGate?: Gate;
/** Same contract as `useTabState`; counts are summed into the tab badge. */
useSectionState: (input: SystemTabStateInput) => SystemTabState;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SystemTabSectionsSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SystemTabSectionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: SystemTabContext
  metadata: { /* SystemTabSectionMetadata */ },
});
```

### `plugin.catalog.system-tabs`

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
import { createSlotExtension } from "@checkstack/frontend-api";
import { SystemTabsSlot } from "@checkstack/catalog-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SystemTabsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: SystemTabContext
  metadata: { /* SystemTabMetadata */ },
});
```

## Backend extension points

### `catalog.systemHub`

Contribute a source to the system hub: the situation and recent-activity slices shown for a system.

- Export: `systemHubExtensionPoint` from `@checkstack/catalog-backend`
- Defined in: `core/catalog-backend/src/system-hub/extension-point.ts`
- Interface: `SystemHubExtensionPoint`

Interface (`SystemHubExtensionPoint`):

```ts
register(contributor: SystemHubContributor): void;
```

Usage:

```ts
import { systemHubExtensionPoint } from "@checkstack/catalog-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(systemHubExtensionPoint).register(/* contributor: SystemHubContributor */);
```
