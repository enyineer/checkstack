---
title: "Extension catalog: status-page"
description: "Slots and extension points defined by the status-page plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/status-page-common`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `statuspage.builder.scope-source`

Contribution point for the status-page builder's scope pickers. The status page is a platform surface: it DEFINES this slot and stays ignorant of where systems, groups and environments come from; the plugin that owns them (the catalog) SUPPLIES a loader here. Contributions are concatenated in plugin order. The extension has no component; contribute it with `ext.metadata(...)`.

- Export: `StatusPageScopeSourceSlot` from `@checkstack/status-page-common`
- Defined in: `core/status-page-common/src/slots.ts`
- Context: `undefined`
- Metadata: `StatusPageScopeSourceMetadata`

Metadata (`StatusPageScopeSourceMetadata`, extends SlotOrdering):

```ts
/** Loads the options this contributor owns, as the signed-in user (scope `rpcApi` to your own plugin with `rpcApi.forPlugin(MyApi)`), so the builder only offers what that user may read. Omitted lists contribute nothing. */
loadScopeOptions: (ctx: { rpcApi: RpcApi; }) => Promise<Partial<StatusPageScopeOptions>>;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { StatusPageScopeSourceSlot } from "@checkstack/status-page-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(StatusPageScopeSourceSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { loadScopeOptions }, // required fields of StatusPageScopeSourceMetadata
});
```

### `statuspage.public-event-detail`

A public detail page for one kind of item a status page widget links to. status-page owns the slot and the generic `/<kind>/<id>` route on both the in-app public page and the custom-domain bundle; the plugin that owns the item kind contributes the page (incident-frontend contributes `incident`, maintenance-frontend `maintenance`). The filler ships in the plugin's lean public remote (the one its backend widget names as `rendererRemote`), so the custom-domain bundle, which loads no plugins, still renders it.

- Export: `PublicEventDetailSlot` from `@checkstack/status-page-common`
- Defined in: `core/status-page-common/src/public-event-detail-slot.ts`
- Context: `PublicEventDetailContext`
- Metadata: `PublicEventDetailMetadata`

Context (`PublicEventDetailContext`):

```ts
/** Slug of the published status page the item is shown on. */
slug: string;
/** Id of the item (an incident id, a maintenance id, a third-party item id). */
id: string;
/** Where "Back" leads: the status page itself. */
backHref: string;
/** Builds the href of a detail page for `{ kind, id }` (a `#` mention of another item on the page), or `undefined` when it has none. */
buildDetailHref: (args: { kind: string; id: string }) => string | undefined;
```

Metadata (`PublicEventDetailMetadata`, extends SlotOrdering):

```ts
/** The detail kind the filler renders: the `detailKind` a widget declares on the items it links to, and the `<kind>` segment of the public URL (`/<kind>/<id>`). Lowercase kebab-case, e.g. `incident`. */
kind: string;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { PublicEventDetailSlot } from "@checkstack/status-page-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(PublicEventDetailSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: PublicEventDetailContext
  metadata: { kind }, // required fields of PublicEventDetailMetadata
});
```

### `statuspage.widget-editor-part`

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

Metadata (`StatusWidgetEditorPartMetadata`, extends SlotOrdering):

```ts
/** The part id (`WidgetEditorPart.id`). */
partId: string;
/** The config keys the part edits; the shared form skips them. */
keys: readonly string[];
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { StatusWidgetEditorPartSlot } from "@checkstack/status-page-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(StatusWidgetEditorPartSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: StatusWidgetEditorPartProps
  metadata: { partId, keys }, // required fields of StatusWidgetEditorPartMetadata
});
```

### `statuspage.widget-renderer`

Frontend counterpart of the backend `statusWidgetTypeExtensionPoint`. A plugin that contributes a widget TYPE on the backend contributes its RENDERER here so its widget actually draws on a status page. The status-page frontend resolves a block's renderer by `widgetTypeId`; built-in renderers are always present, plugin-contributed ones are merged in from this slot.

- Export: `StatusWidgetRendererSlot` from `@checkstack/status-page-common`
- Defined in: `core/status-page-common/src/slots.ts`
- Context: `StatusWidgetRendererProps`
- Metadata: `StatusWidgetRendererMetadata`

Context (`StatusWidgetRendererProps`):

```ts
data: TDto;
label?: string;
/** Resolves a `#` mention inside authored markdown to a public href, or `undefined` to render it as plain text. Passed by the host as a PROP (not a context): a renderer ships in the owning plugin's lean public remote, which does not share React contexts with the status-page bundle that renders it. Absent on surfaces that resolve nothing (the builder preview). */
resolveMention?: PublicMentionResolver;
/** Builds the href of the public detail page of an item (`{ kind, id }`), or `undefined` when detail linking is not available (the builder preview). A prop for the same reason as `resolveMention`. */
buildDetailHref?: BuildDetailHref;
```

Metadata (`StatusWidgetRendererMetadata`, extends SlotOrdering):

```ts
/** The qualified widget-type id, e.g. `myplugin.latency` (matches the block type). */
widgetTypeId: string;
/** Where the widget's CONTENT is managed, shown as a link on the widget's block in the status-page builder (e.g. the announcements widget links to the Announcements settings page). The owning plugin supplies it, so the builder never needs to know the domain. */
manageLink?: StatusWidgetManageLink;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { StatusWidgetRendererSlot } from "@checkstack/status-page-common";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(StatusWidgetRendererSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: StatusWidgetRendererProps
  metadata: { widgetTypeId }, // required fields of StatusWidgetRendererMetadata
});
```
