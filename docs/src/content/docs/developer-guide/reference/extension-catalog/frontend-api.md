---
title: "Extension catalog: frontend-api (part 1 of 2)"
description: "Slots and extension points defined by the frontend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/frontend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

This page is split to stay small. All parts: part 1, [part 2](/checkstack/developer-guide/reference/extension-catalog/frontend-api-part-2/).

## Frontend slots

### `core.dashboard.widget`

A section of the dashboards plugin's widget picker and the stacked fallback of Home. `title` and `description` in the metadata name it.

- Export: `DashboardSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `undefined`
- Metadata: `DashboardSectionMetadata`

Metadata (`DashboardSectionMetadata`, extends SlotOrdering, SlotHeading):

```ts
description?: Text;
icon?: React.ComponentType<{ className?: string }>;
defaultSize?: { w: number; h: number };
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { DashboardSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(DashboardSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  // metadata: { ... } is optional (DashboardSectionMetadata)
});
```

### `core.forms.field-renderer`

Plugins contribute renderers for field kinds the built-in set cannot express (and may override a built-in kind with a higher `precedence`). Every form in the product (`SchemaForm`, `DynamicForm`) looks a field's kind up here first, so a contributed kind renders the same on every page. Contribute with `defineFieldRenderer`.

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
/** Change this field AND its siblings in ONE update: each key of `patch` is a top-level field of the form and replaces that field's value. A renderer that owns derived state in a sibling (the HTTP flow editor keeps its secret mapping in step with the steps) must use this instead of calling `onChange` and then writing the sibling, which would read stale values and drop one of the two edits. Absent in a host that cannot patch siblings. */
onFormChange?: (args: { patch: Readonly<Record<string, unknown>> }) => void;
/** Report problems the renderer finds that the form's own validation cannot (checks across list items, say). While the list is not empty the form is INVALID: the page's `onValidChange` reports false and Save is blocked, like any other field error. Paths are relative to the field. Pass `[]` to clear. Call it whenever your own list of problems changes (it ignores a repeat), and `[]` when the renderer unmounts. Absent in a host without validation. */
reportIssues?: (issues: readonly FieldIssue[]) => void;
/** The host form's template completion (`environment.*`, ...), when the page has one. Offer it in your template inputs, next to your own fields. */
completionProvider?: FieldCompletionProvider;
required: boolean;
/** The field currently shows an error. */
invalid: boolean;
/** Every validation problem inside the field's value, with paths relative to the field (from the server's zod issues or the client checks). Empty when the field is valid. Show each where it belongs, a list editor on its own item (the step card at `path[0]`): the form itself only shows a problem of the whole field. */
issues: readonly FieldIssue[];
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
/** Names of the stored secrets the user may reference, when the host knows them (empty when none exist or the caller may not list them). A field that lets the user pick a secret offers these. */
secretNames: readonly string[];
/** Set when the form accepts `{{ ... }}` templates for this field (the automation editor). A picker should then offer "pick or write a template", using `renderTemplateInput` for the template side. */
templating?: { renderTemplateInput: (props: { value: string; onChange: (next: string) => void; }) => React.ReactNode; };
```

Metadata (`FieldRendererMetadata`):

```ts
/** The kind id the renderer draws (a `FieldKind` id). */
kind: string;
/** OVERRIDE strength, not a position: the renderer with the HIGHER `precedence` wins when several claim the same kind (default 0). A plugin overrides a built-in kind by declaring a higher one. On a tie the slot's deterministic order decides (`order`, plugin id, extension id). */
precedence?: number;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { FieldRendererSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(FieldRendererSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: FieldRendererProps<unknown>
  metadata: { /* FieldRendererMetadata: fill in kind: ... */ },
});
```

### `core.forms.options-resolver`

The ONE place a plugin supplies the options of a `field.options(ref)` field, whatever page the form is on (automation editor, health-check editor, settings). The platform form looks the field's resolver up here; the owning plugin contributes it with `defineOptionsResolverExtension`. Entity ids (systems, health checks, streams, ...) use `field.resource` instead.

- Export: `OptionsResolverSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/form-slots.ts`
- Context: `undefined`
- Metadata: `OptionsResolverMetadata`

Metadata (`OptionsResolverMetadata`):

```ts
/** Id of the resolver (an `OptionsResolverRef` id). */
resolver: string;
resolve: (args: OptionsResolverArgs) => Promise<OptionsPage>;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { OptionsResolverSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(OptionsResolverSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  metadata: { /* OptionsResolverMetadata: fill in resolver: ..., resolve: ... */ },
});
```

### `core.home.attention-insert`

One compact line (or nothing) between the verdict and "Needs attention".

- Export: `HomeAttentionInsertSlot` from `@checkstack/frontend-api`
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
import { HomeAttentionInsertSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(HomeAttentionInsertSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  // metadata: { ... } is optional (SlotOrdering)
});
```

### `core.home.section`

A section of the home page (`/`), in the top band (always shown, stacked by `order`) or the lower band (`band: "lower"`: folded while Home is red, hideable). Triage is the top band (`triage`, order 0). With no section, `/` renders the `DashboardSlot` sections.

- Export: `HomeSectionSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`
- Context: `HomeSectionContext`
- Metadata: `HomeSectionMetadata`

Context (`HomeSectionContext`):

```ts
/** Folded to its header (a collapsible `SectionCard`). Never true in the top band. */
collapsed: boolean;
/** Fold or unfold the section; the user's choice sticks. Stable. */
setCollapsed: (collapsed: boolean) => void;
```

Metadata (`HomeSectionMetadata`, extends SlotOrdering, SlotHeading):

```ts
/** Stable section id, lowercase, e.g. `triage` or `pinned-dashboards`. */
id: string;
/** Gate a visitor must pass (team-aware); omit for everyone. */
gate?: Gate;
/** Renders Home's header (the one h1) and, first under it, `<ExtensionSlot slot={HomeTopSlot} />`; the shell then renders neither. Always top band. Without one the shell renders "Home". */
pageTitle?: boolean;
/** `"top"` (default, fixed) or `"lower"` (collapsible, hideable). */
band?: "top" | "lower";
/** Lower band only: may the user hide it. Default `true`. */
hideable?: boolean;
/** pageTitle: eager loading frame. */
fallback?: React.ComponentType;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { HomeSectionSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(HomeSectionSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: HomeSectionContext
  metadata: { /* HomeSectionMetadata: fill in id: ... */ },
});
```

### `core.home.top`

Content rendered at the top of Home (`/`), right under the page title and above the rest of the page. Used for one-time, dismissable cards such as the welcome tour. A filler renders nothing when it has nothing to say. The section that renders Home's title (`pageTitle` in `HomeSectionMetadata`) mounts it; otherwise the shell does.

- Export: `HomeTopSlot` from `@checkstack/frontend-api`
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
import { HomeTopSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(HomeTopSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  // metadata: { ... } is optional (SlotOrdering)
});
```

### `core.home.verdict-warning`

Warning chips in the verdict bar (queue lag).

- Export: `HomeVerdictWarningSlot` from `@checkstack/frontend-api`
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
import { HomeVerdictWarningSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(HomeVerdictWarningSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  // metadata: { ... } is optional (SlotOrdering)
});
```

### `core.page.actions`

Small actions every page offers, in its title row before the "..." menu (the navigation plugin's star toggle). `PageLayout` draws it once the page has content. Read the current page via `usePageContext()`.

- Export: `PageActionsSlot` from `@checkstack/frontend-api`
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
import { PageActionsSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(PageActionsSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  // metadata: { ... } is optional (SlotOrdering)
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
import { extensionScope } from "@checkstack/frontend-api";
import { SettingsShellSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(SettingsShellSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: { children: React.ReactNode }
});
```

### `core.shell.app-status`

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
import { extensionScope } from "@checkstack/frontend-api";
import { AppStatusSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(AppStatusSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: AppStatusSlotContext
});
```

### `core.shell.banner`

Global banners rendered above the whole app chrome (announcements, a maintenance-mode notice, a license warning). The shell mounts every filler in `order`; a filler renders nothing when it has nothing to say. The shell imports no plugin: the owner of a banner contributes it here.

- Export: `AppBannerSlot` from `@checkstack/frontend-api`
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
import { AppBannerSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(AppBannerSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // renders without props
  // metadata: { ... } is optional (SlotOrdering)
});
```

### `core.shell.headless`

Headless components mounted ONCE by the app shell (synchronizers, guards, registrars). They render nothing visible. Use this instead of hiding a headless component inside a visible slot. Also mounted in kiosk mode.

- Export: `ShellHeadlessSlot` from `@checkstack/frontend-api`
- Defined in: `core/frontend-api/src/slots.ts`

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { ShellHeadlessSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(ShellHeadlessSlot, {
  id: "<what-it-adds>",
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

Metadata (`IaBadgeMetadata`, extends SlotOrdering):

```ts
/** The level-1 IA node the badge decorates. */
node: IaNodeId;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { IaBadgeSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(IaBadgeSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: IaBadgeContext
  metadata: { /* IaBadgeMetadata: fill in node: ... */ },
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

Metadata (`IaLandingStatMetadata`, extends SlotOrdering):

```ts
/** Route ids (from `*-common` route definitions) the stat applies to. */
routeIds: string[];
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { IaLandingStatSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(IaLandingStatSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: IaLandingStatContext
  metadata: { /* IaLandingStatMetadata: fill in routeIds: ... */ },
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

Metadata (`NavItemDecoratorMetadata`, extends SlotOrdering):

```ts
/** Qualified resource type the decorator handles, e.g. `catalog.system`. */
resourceType: string;
```

Usage:

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { NavItemDecoratorSlot } from "@checkstack/frontend-api";

const ext = extensionScope({ plugin: pluginMetadata }); // adds your plugin id to every id

// in createFrontendPlugin({ extensions: [...] })
ext.slot(NavItemDecoratorSlot, {
  id: "<what-it-adds>",
  component: MyComponent, // props: NavItemDecoratorContext
  metadata: { /* NavItemDecoratorMetadata: fill in resourceType: ... */ },
});
```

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
