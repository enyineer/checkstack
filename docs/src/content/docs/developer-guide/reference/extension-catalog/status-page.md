---
title: "Extension catalog: status-page"
description: "Slots and extension points defined by the status-page plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/status-page-backend`, `@checkstack/status-page-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `statuspage.builder.scope-source`

Contribution point for the status-page builder's scope pickers. The status page is a platform surface: it DEFINES this slot and stays ignorant of where systems, groups and environments come from; the plugin that owns them (the catalog) SUPPLIES a loader here. Contributions are concatenated in plugin order. The extension has no component; contribute it with `ext.metadata(...)`.

- Export: `StatusPageScopeSourceSlot` from `@checkstack/status-page-common`
- Defined in: `core/status-page-common/src/slots.ts`
- Context: `undefined`
- Metadata: `StatusPageScopeSourceMetadata`

Metadata (`StatusPageScopeSourceMetadata`):

```ts
/** Loads the options this contributor owns, as the signed-in user (scope `rpcApi` to your own plugin with `rpcApi.forPlugin(MyApi)`), so the builder only offers what that user may read. Omitted lists contribute nothing. */
loadScopeOptions: (ctx: { rpcApi: RpcApi; }) => Promise<Partial<StatusPageScopeOptions>>;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { StatusPageScopeSourceSlot } from "@checkstack/status-page-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(StatusPageScopeSourceSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* StatusPageScopeSourceMetadata */ },
});
```

### `statuspage.widgetEditorPart`

Renderers of widget editor parts. The builder looks a widget's declared parts (`withWidgetEditorParts`) up here by id and renders the shared field form for every other config key, so no widget id is special-cased in the builder. Contribute with `defineStatusWidgetEditorPart`.

- Export: `StatusWidgetEditorPartSlot` from `@checkstack/status-page-common`
- Defined in: `core/status-page-common/src/slots.ts`
- Context: `StatusWidgetEditorPartProps`
- Metadata: `StatusWidgetEditorPartMetadata`

Context (`StatusWidgetEditorPartProps`):

```ts
value: T;
onChange: (next: T) => void;
/** Systems and groups the caller may put on the page (the builder's scope options). */
scope: { systems: StatusPageScopeSystem[]; groups: StatusPageScopeGroup[]; };
/** Inline errors of the block config, keyed by config path (`systemIds.0`). */
errors: Readonly<Record<string, string>>;
/** Prefix for DOM ids, unique per block. */
idPrefix: string;
```

Metadata (`StatusWidgetEditorPartMetadata`):

```ts
/** The part id (`WidgetEditorPart.id`). */
partId: string;
/** The config keys the part edits; the shared form skips them. */
keys: readonly string[];
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { StatusWidgetEditorPartSlot } from "@checkstack/status-page-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(StatusWidgetEditorPartSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: StatusWidgetEditorPartProps
  metadata: { /* StatusWidgetEditorPartMetadata */ },
});
```

### `statuspage.widgetRenderer`

Frontend counterpart of the backend `statusWidgetTypeExtensionPoint`. A plugin that contributes a widget TYPE on the backend contributes its RENDERER here so its widget actually draws on a status page. The status-page frontend resolves a block's renderer by `widgetTypeId`; built-in renderers are always present, plugin-contributed ones are merged in from this slot.

- Export: `StatusWidgetRendererSlot` from `@checkstack/status-page-common`
- Defined in: `core/status-page-common/src/slots.ts`
- Context: `StatusWidgetRendererProps`
- Metadata: `StatusWidgetRendererMetadata`

Context (`StatusWidgetRendererProps`):

```ts
data: TDto;
label?: string;
```

Metadata (`StatusWidgetRendererMetadata`):

```ts
/** The qualified widget-type id, e.g. `myplugin.latency` (matches the block type). */
widgetTypeId: string;
/** Where the widget's CONTENT is managed, shown as a link on the widget's block in the status-page builder (e.g. the announcements widget links to the Announcements settings page). The owning plugin supplies it, so the builder never needs to know the domain. */
manageLink?: StatusWidgetManageLink;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { StatusWidgetRendererSlot } from "@checkstack/status-page-common";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(StatusWidgetRendererSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: StatusWidgetRendererProps
  metadata: { /* StatusWidgetRendererMetadata */ },
});
```

## Backend extension points

### `status-page.systemDeletion`

Supply the system deletions that strip a deleted system from email subscribers' filters, without status-page-backend importing the catalog.

- Export: `statusPageSystemDeletionExtensionPoint` from `@checkstack/status-page-backend`
- Defined in: `core/status-page-backend/src/system-deletion.ts`
- Interface: `StatusPageSystemDeletionExtensionPoint`

Interface (`StatusPageSystemDeletionExtensionPoint`):

```ts
provideSystemDeletions(subscribe: (listener: StatusPageSystemDeletedListener) => void): void;
```

Usage:

```ts
import { statusPageSystemDeletionExtensionPoint } from "@checkstack/status-page-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(statusPageSystemDeletionExtensionPoint).provideSystemDeletions(/* subscribe: (listener: StatusPageSystemDeletedListener) => void */);
```

### `statuspage.widgetType`

Register a status page widget type owned by a domain plugin.

- Export: `statusWidgetTypeExtensionPoint` from `@checkstack/status-page-backend`
- Defined in: `core/status-page-backend/src/widget-registry.ts`
- Interface: `StatusWidgetTypeExtensionPoint`

Interface (`StatusWidgetTypeExtensionPoint`):

```ts
/** Register a widget built with `defineWidgetType`. */
register(definition: WidgetTypeRegistration): void;
```

Usage:

```ts
import { statusWidgetTypeExtensionPoint } from "@checkstack/status-page-backend";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(statusWidgetTypeExtensionPoint).register(/* definition: WidgetTypeRegistration */);
```
