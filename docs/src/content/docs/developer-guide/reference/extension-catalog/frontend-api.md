---
title: "Extension catalog: frontend-api"
description: "Slots and extension points defined by the frontend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/frontend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Frontend slots

### `core.home-section`

A section of the home page (`/`), in the top band (always shown, stacked by `order`) or the lower band (`band: "lower"`: one line while Home is red, hideable). Triage is the top band (`triage`, order 0). With no section, `/` renders the `DashboardSlot` sections.

- Export: `HomeSectionSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `HomeSectionContext`
- Metadata: `HomeSectionMetadata`

Context (`HomeSectionContext`):

```ts
/** Render ONE `CollapsedSectionRow` (or nothing). Never true in the top band. */
collapsed: boolean;
/** Expand the section. Stable. */
expand: () => void;
```

Metadata (`HomeSectionMetadata`):

```ts
/** Stable section id, lowercase, e.g. `triage` or `pinned-dashboards`. */
id: string;
/** Position within the band (lower first). Triage is `0`; leave room between sections. */
order?: number;
/** Gate a visitor must pass (team-aware); omit for everyone. */
gate?: Gate;
/** Renders Home's header (the one h1) and, first under it, `<ExtensionSlot slot={HomeTopSlot} />`; the shell then renders neither. Always top band. Without one the shell renders "Home". */
pageTitle?: boolean;
/** `"top"` (default, fixed) or `"lower"` (collapsible, hideable). */
band?: "top" | "lower";
/** Label of the collapsed row and the Customize menu. Default: the id. */
title?: string;
/** Lower band only: may the user hide it. Default `true`. */
hideable?: boolean;
/** pageTitle: eager loading frame. */
fallback?: React.ComponentType;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { HomeSectionSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(HomeSectionSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: HomeSectionContext
  metadata: { /* HomeSectionMetadata */ },
});
```

### `core.home.attention-insert`

One compact line (or nothing) between the verdict and "Needs attention".

- Export: `HomeAttentionInsertSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { HomeAttentionInsertSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(HomeAttentionInsertSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
});
```

### `core.home.top`

Content rendered at the top of Home (`/`), right under the page title and above the rest of the page. Used for one-time, dismissable cards such as the welcome tour. A filler renders nothing when it has nothing to say. The section that renders Home's title (`pageTitle` in `HomeSectionMetadata`) mounts it; otherwise the shell does.

- Export: `HomeTopSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { HomeTopSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(HomeTopSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
});
```

### `core.home.verdict-warning`

Warning chips in the verdict bar (queue lag).

- Export: `HomeVerdictWarningSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { HomeVerdictWarningSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(HomeVerdictWarningSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
});
```

### `core.layout.app-status`

Headless slot mounted ONCE by the app shell. Domain plugins fill it with a component that renders nothing and reports "the worst status across what this user can see"; the shell combines the reports with `worstStatus` and drives the live favicon from them. The shell stays ignorant of which domains register (dependency direction: the platform defines the slot, the owning plugin supplies the data).

- Export: `AppStatusSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `AppStatusSlotContext`

Context (`AppStatusSlotContext`):

```ts
reportStatus: (sourceId: string, status?: StatusKind) => void;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { AppStatusSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(AppStatusSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: AppStatusSlotContext
});
```

### `core.layout.navbar.user-menu.items`

The user menu's single item slot, rendered below the profile header and its divider. There is deliberately only ONE: an earlier design had this slot plus a `UserMenuItemsBottomSlot` for a second, divider-separated section, but the top slot was never rendered by anything and every real contribution landed in the bottom one. Order within the menu is expressed by `priority`, not by choosing between two slots.

- Export: `UserMenuItemsSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `UserMenuItemsContext`
- Metadata: `UserMenuItemsMetadata`

Context (`UserMenuItemsContext`):

```ts
accessRules: string[];
hasCredentialAccount: boolean;
```

Metadata (`UserMenuItemsMetadata`):

```ts
priority?: number;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { UserMenuItemsSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(UserMenuItemsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: UserMenuItemsContext
  metadata: { /* UserMenuItemsMetadata */ },
});
```

### `core.settings.shell`

The settings shell: ONE filler (contributed by `@checkstack/settings-frontend`) wraps every page under `/settings` with the section nav, search and page gate. Without a filler the app renders settings pages bare.

- Export: `SettingsShellSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/settings.tsx`
- Context: `{ children: React.ReactNode }`

Context:

```ts
children: React.ReactNode;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SettingsShellSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SettingsShellSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: { children: React.ReactNode }
});
```

### `core.shell.breadcrumb.actions`

Small actions at the end of the shell's breadcrumb row (the navigation plugin's star toggle). Read the current page via `usePageContext()`.

- Export: `BreadcrumbActionsSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { BreadcrumbActionsSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(BreadcrumbActionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
});
```

### `core.shell.headless`

Headless components mounted ONCE by the app shell (synchronizers, guards, registrars). They render nothing visible. Use this instead of hiding a headless component inside a visible slot. Also mounted in kiosk mode.

- Export: `ShellHeadlessSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { ShellHeadlessSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(ShellHeadlessSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
});
```

### `core.shell.ia-badge`

A live badge on a level-1 sidebar entry (e.g. open incidents). The filler renders nothing when there is nothing to report.

- Export: `IaBadgeSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `IaBadgeContext`
- Metadata: `IaBadgeMetadata`

Context (`IaBadgeContext`):

```ts
/** `docked`: a count; `rail`: a small mark with an aria label. */
mode: "docked" | "rail";
```

Metadata (`IaBadgeMetadata`):

```ts
/** The level-1 IA node the badge decorates. */
node: IaNodeId;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { IaBadgeSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(IaBadgeSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: IaBadgeContext
  metadata: { /* IaBadgeMetadata */ },
});
```

### `core.shell.landing.stat`

A count on a shell landing page card (`/monitors`, `/explore`), e.g. "12 health checks". Contribute one only where a cheap read exists; the filler renders nothing while loading or on error.

- Export: `IaLandingStatSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `IaLandingStatContext`
- Metadata: `IaLandingStatMetadata`

Context (`IaLandingStatContext`):

```ts
/** The child route the landing card links to. */
routeId: string;
```

Metadata (`IaLandingStatMetadata`):

```ts
/** Route ids (from `*-common` route definitions) the stat applies to. */
routeIds: string[];
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { IaLandingStatSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(IaLandingStatSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: IaLandingStatContext
  metadata: { /* IaLandingStatMetadata */ },
});
```

### `core.shell.nav-item.decorator`

A small decoration (usually a status glyph) before a Starred / Recent entry that points at a resource. Domain plugins contribute one per resource type they own, so the navigation plugin never imports a domain package.

- Export: `NavItemDecoratorSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `NavItemDecoratorContext`
- Metadata: `NavItemDecoratorMetadata`

Context (`NavItemDecoratorContext`):

```ts
resourceType: string;
resourceId: string;
/** Ids of EVERY Starred / Recent item of this resource type, sorted and referentially stable between renders. A decorator that needs data per resource issues ONE bulk read keyed on this list: every row then shares the same query (deduped) instead of fetching row by row. */
siblingIds: readonly string[];
```

Metadata (`NavItemDecoratorMetadata`):

```ts
/** Qualified resource type the decorator handles, e.g. `catalog.system`. */
resourceType: string;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { NavItemDecoratorSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(NavItemDecoratorSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: NavItemDecoratorContext
  metadata: { /* NavItemDecoratorMetadata */ },
});
```

### `core.shell.palette.results`

Headless sources of command palette rows that live on the client (the navigation plugin's Recent items). Mounted only while the palette is open. Rows from a source come first while the query is empty and after the page results once the user types.

- Export: `PaletteResultsSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `PaletteResultsContext`

Context (`PaletteResultsContext`):

```ts
/** The text typed into the palette (empty right after opening). */
query: string;
/** Report the rows this source contributes for the current query (call it again whenever they change; an empty list clears them). `sourceId` keeps one source from overwriting another. */
onResults: (props: { sourceId: string; results: PaletteSlotResult[]; }) => void;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { PaletteResultsSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(PaletteResultsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: PaletteResultsContext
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
```

Metadata (`ShellRightPanelMetadata`):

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
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { ShellRightPanelSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(ShellRightPanelSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: ShellRightPanelContext
  metadata: { /* ShellRightPanelMetadata */ },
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

Metadata (`SidebarTopBandMetadata`):

```ts
priority?: number;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { SidebarTopBandSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(SidebarTopBandSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: SidebarTopBandContext
  metadata: { /* SidebarTopBandMetadata */ },
});
```

### `core.shell.topbar.actions`

Right-hand top bar actions: notification bell and account menu.

- Export: `TopBarActionsSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `undefined`
- Metadata: `TopBarActionsMetadata`

Metadata (`TopBarActionsMetadata`):

```ts
/** Fixed position group, left to right: notifications, then account. */
position: "notifications" | "account";
/** Order within the group (lower first, default 0). */
priority?: number;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TopBarActionsSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(TopBarActionsSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* TopBarActionsMetadata */ },
});
```

### `core.shell.topbar.scope`

Global scope controls the shell cannot own because a domain plugin owns the data (the environment picker is contributed by the catalog plugin). Shown on every app page whose route keeps `scope.environment` on (the default).

- Export: `TopBarScopeSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `undefined`
- Metadata: `TopBarScopeMetadata`

Metadata (`TopBarScopeMetadata`):

```ts
/** Which global scope control the extension renders. */
kind: "environment";
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TopBarScopeSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(TopBarScopeSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* TopBarScopeMetadata */ },
});
```

### `core.shell.topbar.search`

The top bar's search entry (the command palette trigger).

- Export: `TopBarSearchSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { TopBarSearchSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(TopBarSearchSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
});
```

### `dashboard`

Core layout slots - no context required

- Export: `DashboardSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `undefined`
- Metadata: `DashboardSectionMetadata`

Metadata (`DashboardSectionMetadata`):

```ts
priority?: number;
title?: Text;
description?: Text;
icon?: React.ComponentType<{ className?: string }>;
defaultSize?: { w: number; h: number };
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { DashboardSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(DashboardSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* DashboardSectionMetadata */ },
});
```

### `forms.field-renderer`

Plugins contribute renderers for field kinds the built-in set cannot express (and may override a built-in kind with a higher rank). Every form in the product (`SchemaForm`, `DynamicForm`) looks a field's kind up here first, so a contributed kind renders the same on every page. Contribute with `defineFieldRenderer`.

- Export: `FieldRendererSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/form-slots.ts`
- Context: `FieldRendererProps<unknown>`
- Metadata: `FieldRendererMetadata`

Context (`FieldRendererProps`):

```ts
/** DOM id of the control (the label points at it). */
id: string;
label: string;
/** Short helper text under the label. */
description?: string;
value: T | undefined;
/** Emit the next value; `undefined` clears the field. */
onChange: (next: T | undefined) => void;
required: boolean;
/** The field currently shows an error. */
invalid: boolean;
/** DOM id of the error message, for `aria-describedby`. */
errorId?: string;
disabled?: boolean;
/** The field's JSON Schema node, with every `x-*` hint. */
schema: Readonly<Record<string, unknown>>;
/** The field's `x-field-options`. */
options: Readonly<Record<string, unknown>>;
/** Current values of the form the field is in. */
formValues: Readonly<Record<string, unknown>>;
/** Values the page hosting the form supplies (`FormHostProvider`), e.g. the sibling strategy config a collector field depends on. */
hostValues: Readonly<Record<string, unknown>>;
/** Set when the form accepts `{{ ... }}` templates for this field (the automation editor). A picker should then offer "pick or write a template", using `renderTemplateInput` for the template side. */
templating?: { renderTemplateInput: (props: { value: string; onChange: (next: string) => void; }) => React.ReactNode; };
```

Metadata (`FieldRendererMetadata`):

```ts
/** The kind id the renderer draws (a `FieldKind` id). */
kind: string;
/** Higher wins when several renderers claim the same kind (default 0). A plugin can override a built-in kind this way. */
rank?: number;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { FieldRendererSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(FieldRendererSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // props: FieldRendererProps<unknown>
  metadata: { /* FieldRendererMetadata */ },
});
```

### `forms.options-resolver`

The ONE place a plugin supplies the options of a `field.options(ref)` field, whatever page the form is on (automation editor, health-check editor, settings). The platform form looks the field's resolver up here; the owning plugin contributes it with `defineOptionsResolverExtension`. Entity ids (systems, health checks, streams, ...) use `field.resource` instead.

- Export: `OptionsResolverSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/form-slots.ts`
- Context: `undefined`
- Metadata: `OptionsResolverMetadata`

Metadata (`OptionsResolverMetadata`):

```ts
/** Id of the resolver (an `OptionsResolverRef` id). */
resolver: string;
resolve: (args: OptionsResolverArgs) => Promise<ContributedOption[]>;
```

Usage:

```tsx
import { createSlotExtension } from "@checkstack/frontend-api";
import { OptionsResolverSlot } from "@checkstack/frontend-api";

// in createFrontendPlugin({ extensions: [...] })
createSlotExtension(OptionsResolverSlot, {
  id: "<your-plugin>.<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* OptionsResolverMetadata */ },
});
```
