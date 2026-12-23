---
title: "Extension catalog: frontend-api (part 2 of 2)"
description: "Slots and extension points defined by the frontend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/frontend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

This page is split to stay small. All parts: [part 1](/checkstack/developer-guide/reference/extension-catalog/frontend-api/), part 2.

## Frontend slots

### `core.shell.palette.results`

Headless sources of command palette rows that live on the client (the navigation plugin's Recent items). Mounted only while the palette is open. Rows from a source come first while the query is empty and after the page results once the user types; sources are mounted in `order`.

- Export: `PaletteResultsSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `PaletteResultsContext`
- Metadata: `SlotOrdering`

Context (`PaletteResultsContext`):

```ts
/** The text typed into the palette (empty right after opening). */
query: string;
/** Report the rows this source contributes for the current query (call it again whenever they change; an empty list clears them). `sourceId` keeps one source from overwriting another. */
onResults: (props: { sourceId: string; results: PaletteSlotResult[]; }) => void;
```

Metadata (`SlotOrdering`):

```ts
/** Position among the slot's fillers (lower first, default `0`). */
order?: number;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { PaletteResultsSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(PaletteResultsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: PaletteResultsContext
  // metadata: { ... } is optional (SlotOrdering)
});
```

### `core.shell.right-panel`

Page-aware right-hand panels (the Assistant). The shell renders a toggle in the top bar for each registered panel and mounts the open one as a right column (a sheet on small screens).

- Export: `ShellRightPanelSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `ShellRightPanelContext`
- Metadata: `ShellRightPanelMetadata`

Context (`ShellRightPanelContext`):

```ts
/** Close the panel. */
onClose: () => void;
/** How the shell currently shows the panel: `"docked"` (a column beside the page), `"sheet"` (modal, over the page) or `"bottom-dock"` (non-modal, at the bottom edge). */
presentation: "docked" | "sheet" | "bottom-dock";
/** Whether a `"bottom-dock"` panel is collapsed to one compact row. The panel stays mounted either way (its state survives); while collapsed it should render only a one-line summary. Always false for the other presentations. */
collapsed: boolean;
/** Collapse or expand a `"bottom-dock"` panel (no-op elsewhere). */
setCollapsed: (collapsed: boolean) => void;
```

Metadata (`ShellRightPanelMetadata`, extends SlotOrdering):

```ts
/** Stable id; the open panel is kept in the URL as `?panel=<id>`. */
id: string;
/** Label of the top bar toggle button and the panel heading. */
label: Text;
/** Keyboard shortcut, e.g. `"mod+j"` (mod = Cmd on macOS, Ctrl elsewhere). */
shortcut?: string;
/** Do not render a top bar toggle: the panel is opened from elsewhere (a menu entry, a card, a link such as `?panel=<id>`). Its shortcut still works. */
hideToggle?: boolean;
/** Other URL params the panel owns (e.g. the tour's `chapter`). The shell keeps an open panel open across navigation and carries these along with `?panel=`, so a link that leaves them out does not reset the panel. */
keepParams?: readonly string[];
/** Gate the panel needs. The shell shows the toggle, registers the shortcut and mounts the panel only for users who pass it (`useGateAccess`), so nobody gets a button that opens a "no access" screen. */
gate?: Gate;
/** How the panel presents itself on a narrow screen. `"sheet"` (default) is a modal sheet below `md` that covers the page: right for a panel that is a full task of its own (the Assistant). `"bottom-dock"` is a NON-modal card docked to the bottom edge below `lg` with no backdrop, so the page stays visible and usable while the panel is open: right for a panel that talks ABOUT the page (the tour). A bottom-dock panel can be collapsed to one compact row (see `ShellRightPanelContext.collapsed`). */
mobilePresentation?: ShellPanelMobilePresentation;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { ShellRightPanelSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(ShellRightPanelSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: ShellRightPanelContext
  metadata: { id, label }, // required fields of ShellRightPanelMetadata
});
```

### `core.shell.sidebar.mode`

A sidebar MODE: a section of the app (Settings) that replaces the app sidebar's contents with its own navigation, like the Settings of Linear or GitHub. The owning plugin fills the slot; the shell resolves the mode from the URL and never imports the plugin. The filler renders its own "Back to app" link at the top (using `backTo`) and its list below; the shell keeps the column chrome (width, scroll, drawer).

- Export: `SidebarModeSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `SidebarModeContext`
- Metadata: `SidebarModeMetadata`

Context (`SidebarModeContext`):

```ts
/** `docked`: the 224px desktop column (a mode filler is never rendered as the 88px rail: its list needs labels, so the shell widens the rail to docked while the mode is active). `drawer`: inside the mobile drawer. */
mode: "docked" | "drawer";
/** Called after an entry was clicked (closes the mobile drawer). */
onNavigate?: () => void;
/** Where the "Back to app" link goes: the last location outside the mode's path prefix (the shell tracks it), falling back to Home. */
backTo: string;
```

Metadata (`SidebarModeMetadata`, extends SlotOrdering):

```ts
/** The URL prefix the mode owns (e.g. `/settings`): the path itself and everything under it. While the location is inside it, the shell renders this filler INSTEAD of the app sidebar's level-1 list. */
pathPrefix: string;
/** Accessible name of the mode's navigation (drawer title). */
label: Text;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SidebarModeSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SidebarModeSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: SidebarModeContext
  metadata: { pathPrefix, label }, // required fields of SidebarModeMetadata
});
```

### `core.shell.sidebar.top`

The band above the level-1 sidebar entries (Starred and Recent).

- Export: `SidebarTopBandSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `SidebarTopBandContext`
- Metadata: `SidebarTopBandMetadata`

Context (`SidebarTopBandContext`):

```ts
/** `docked` shows full rows; `rail` shows one compact item with a flyout. */
mode: "docked" | "rail";
/** Called after an entry was clicked (closes the mobile drawer). */
onNavigate?: () => void;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SidebarTopBandSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SidebarTopBandSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: SidebarTopBandContext
  // metadata: { ... } is optional (SidebarTopBandMetadata)
});
```

### `core.shell.topbar.actions`

Right-hand top bar actions: notification bell and account menu.

- Export: `TopBarActionsSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `undefined`
- Metadata: `TopBarActionsMetadata`

Metadata (`TopBarActionsMetadata`, extends SlotOrdering):

```ts
/** Fixed position group, left to right: notifications, then account. `order` sorts within the group (lower first, default 0). */
position: "notifications" | "account";
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { TopBarActionsSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TopBarActionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { position }, // required fields of TopBarActionsMetadata
});
```

### `core.shell.topbar.scope`

Global scope controls the shell cannot own because a domain plugin owns the data (the environment picker is contributed by the catalog plugin). Shown on every app page whose route keeps `scope.environment` on (the default).

- Export: `TopBarScopeSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `undefined`
- Metadata: `TopBarScopeMetadata`

Metadata (`TopBarScopeMetadata`, extends SlotOrdering):

```ts
/** Which global scope control the extension renders (`"environment"` is the one the shell's `scope.environment` route flag toggles). Open on purpose: a plugin may contribute another control kind (a region picker), and the shell renders every filler in `order`. */
kind: string;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { TopBarScopeSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TopBarScopeSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { kind }, // required fields of TopBarScopeMetadata
});
```

### `core.shell.topbar.search`

The top bar's search entry (the command palette trigger).

- Export: `TopBarSearchSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `undefined`
- Metadata: `SlotOrdering`

Metadata (`SlotOrdering`):

```ts
/** Position among the slot's fillers (lower first, default `0`). */
order?: number;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { TopBarSearchSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(TopBarSearchSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  // metadata: { ... } is optional (SlotOrdering)
});
```

### `core.shell.user-menu.items`

The user menu's single item slot, rendered below the profile header and its divider. Order within the menu is expressed by `order`.

- Export: `UserMenuItemsSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `UserMenuItemsContext`
- Metadata: `UserMenuItemsMetadata`

Context (`UserMenuItemsContext`):

```ts
/** Id of the signed-in user. */
userId: string;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { UserMenuItemsSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(UserMenuItemsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: UserMenuItemsContext
  // metadata: { ... } is optional (UserMenuItemsMetadata)
});
```

### `core.signals.foreign`

Opt-in to another plugin's realtime signals. The shell invalidates a signal's OWNING plugin's react-query cache automatically; a plugin whose queries embed another plugin's data (the dependency map embeds system status) contributes here so those signals also invalidate ITS cache (`[[<contributing plugin id>]]`). Metadata-only; use it ONLY for genuine cross-plugin reactivity, never for the plugin's own signals.

- Export: `ForeignSignalsSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `undefined`
- Metadata: `ForeignSignalsMetadata`

Metadata (`ForeignSignalsMetadata`, extends SlotOrdering):

```ts
/** Signals owned by ANOTHER plugin that must also invalidate the contributor's queries. */
signals: readonly Signal<unknown>[];
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { ForeignSignalsSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(ForeignSignalsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { signals }, // required fields of ForeignSignalsMetadata
});
```
