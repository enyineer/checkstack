---
title: "App shell"
description: "The Porcelain app shell: sidebar, top bar, breadcrumbs, global scope, page context, kiosk mode, Starred and Recent, and the slots plugins fill."
---

The app shell is the chrome around every `chrome: "app"` page: the sidebar, the top bar, the breadcrumb row and an optional right-hand panel. It lives in `core/frontend` and knows no domain plugin. Plugins fill it through slots defined in `@checkstack/frontend-api`, and pages talk to it through a few hooks: `useGlobalScope()`, `useBreadcrumbLabel()`, `usePageContext()` and `useKioskMode()`.

## Layout

- **Sidebar.** Starred and Recent at the top (`SidebarTopBandSlot`), then the seven level-1 entries from `IA_LEVEL1`, then Settings at the bottom. The active root lists its children. Below 1280px it collapses to an 88px rail where each item shows its icon above its label, with a flyout for the children; `[` toggles the mode and the choice is kept per browser. The mobile drawer reuses the docked list. Level-1 entries carry live badges from `IaBadgeSlot`. A badge renders through `NavBadge` from `@checkstack/ui` (status glyph plus a monospace count in the status colour, a lone glyph on the rail), so every entry looks the same; `scripts/nav-badge-style.test.ts` fails on a badge filler that does not. Starred rows can be reordered with a drag handle (pointer or keyboard: focus the handle, press Space, move with the arrow keys, press Space to drop); rows jump instead of sliding when the user prefers reduced motion.
- **Top bar.** The same on every app page: search (`TopBarSearchSlot`), the freshness marker, the environment picker (`TopBarScopeSlot`), the time range (only where the route uses it), one toggle per right-hand panel, then notifications and the account menu (`TopBarActionsSlot`).
- **Breadcrumb row.** Built from the IA tree, never from history. A link that crosses areas can carry a "Back to" origin in history state. `BreadcrumbActionsSlot` adds actions at the end of the row (the star toggle).
- **Right panel.** `ShellRightPanelSlot` panels (the Assistant) open in a column beside the page from `md` up and as a sheet over the page on narrow screens; the open panel is kept in the URL as `?panel=<id>`. The shell carries the open panel (and any params the panel lists in `keepParams`, such as the tour's `chapter`) to the next page until the user closes it, so navigating does not close a panel; Back and Forward restore history as it was, and closing removes the panel's own params too. A panel that declares `accessRule` in its metadata gets its toggle, shortcut and body only for users who hold the rule (checked through the `AccessApi`).
- **Landing pages.** `/monitors`, `/explore` and `/settings` are shell pages that list the child pages the user can open, with counts from `IaLandingStatSlot` where a plugin contributes a cheap one.

The chrome starts with a **Skip to content** link to the focusable `<main>` (`MAIN_CONTENT_ID`). `PageHeader` renders the page title as the page's only `h1` (sections are `h2`, and Markdown demotes a content `#` heading to `h2`); a page outside `PageLayout`, such as a minimal-chrome auth card, passes `as="h1"` to `CardTitle`. `scripts/single-page-h1.test.ts` and `core/frontend/src/skip-link.test.ts` guard both.

## Full-height surfaces and safe areas

The shell is a fixed-height box with one inner scroller, so the document itself never scrolls. Size every full-height surface (a page backdrop, a drawer, a dialog or panel max height) with the dynamic viewport: `h-dvh`, `min-h-dvh` or `max-h-[60dvh]`. Never use `h-screen`, `min-h-screen`, `max-h-screen` or a raw `vh` value. On a phone `100vh` is the viewport with the browser toolbars hidden, so the bottom of the page sits under the toolbar and the gesture bar and cannot be reached. `scripts/viewport-units.test.ts` fails on any of them in frontend source.

`index.html` sets `viewport-fit=cover`, so the page reaches under the system bars. The shell pads itself by `env(safe-area-inset-*)` (0 on desktop): the top and sides on the outer box, and the bottom through an end-of-page spacer after the routed page. A surface you pin to the bottom edge (a sticky save bar, a toast, a bottom sheet) must add the bottom inset too:

```tsx
<div className="sticky bottom-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
  <SaveBar />
</div>
```

`EditorPage`'s save footer, toasts, `SheetContent` and the Test drawer already do this.

## Shell slots

| Slot | Context / metadata | Use it for |
|---|---|---|
| `ShellHeadlessSlot` | none | Headless components mounted once (synchronizers, guards, mention registrars). Also mounted in kiosk mode. |
| `TopBarSearchSlot` | none | The command palette trigger. |
| `TopBarScopeSlot` | metadata `{ kind: "environment" }` | Global scope controls a domain plugin owns (catalog's environment picker). |
| `TopBarActionsSlot` | metadata `{ position: "notifications" \| "account", priority? }` | The bell and the account menu. |
| `ShellRightPanelSlot` | context `{ onClose }`, metadata `{ id, label, shortcut?, gate?, keepParams? }` | Page-aware right-hand panels. |
| `PaletteResultsSlot` | context `{ query, onResults }` | Headless client-side sources of command palette rows (the navigation plugin's Recent items). Rows lead while the query is empty. |
| `SidebarTopBandSlot` | context `{ mode, onNavigate? }` | The band above the level-1 entries. |
| `IaBadgeSlot` | context `{ mode }`, metadata `{ node }` | A live badge on a level-1 entry. The triage plugin fills it for Home (unacknowledged systems in the user's scope). |
| `AppStatusSlot` | context `{ reportStatus }` | Headless: report the worst status the user can see; drives the live favicon. The triage plugin reports `getIssueCount().worstStatus`. |
| `HomeSectionSlot` | context `{ collapsed, expand }`, metadata `{ id, order?, gate?, band?, title?, hideable? }` | A section of Home (`/`), in the top band or the collapsible lower band. See [extension points](/checkstack/developer-guide/frontend/extension-points/). |
| `NavItemDecoratorSlot` | context `{ resourceType, resourceId, siblingIds }`, metadata `{ resourceType }` | A status glyph before a Starred / Recent resource. `siblingIds` lists every item of that type in the band, so a decorator issues one shared bulk read instead of one per row. The health-check plugin fills it for `catalog.system`. |
| `BreadcrumbActionsSlot` | none | Small actions at the end of the breadcrumb row. |
| `IaLandingStatSlot` | context `{ routeId }`, metadata `{ routeIds }` | A count on a landing page card. |

```tsx
// extensions: [ ... ] of createFrontendPlugin; the id becomes "myplugin.shell.synchronizer"
ext.headless({
  id: "shell.synchronizer",
  component: MySynchronizer,
})
```

## Route options the shell reads

```ts
{
  route: myRoutes.routes.view,
  load: () => import("./ViewPage").then((m) => ({ default: m.ViewPage })),
  // Which global scope controls the page uses. Default: environment on, time off.
  scope: { time: true },
  // `?kiosk` renders the page in wall mode.
  kiosk: true,
  // Starrable, and visits land in Recent. A resource route names its type
  // and id param so the label follows renames; `true` stores the page itself.
  recent: { resourceType: myResourceTypes.widget, idParam: "widgetId" },
}
```

Settings pages never show the time range.

## Global scope

`useGlobalScope()` returns the environment and time range every page shares. Both live in the URL (`env`, `from`, `to`, `refresh`), so links are shareable, and they are sticky: a value you chose carries onto the next page that uses that control and whose URL has none.

```tsx
const scope = useGlobalScope();
const stats = client.getStats.useGatedQuery({
  environmentId: scope.environmentId, // undefined = all environments
  from: scope.resolved.start,
  to: scope.resolved.end,
});
```

- The time grammar (`now-6h`, ISO dates, presets, refresh intervals) lives in `@checkstack/common` (`TimeRangeSchema`, `resolveTimeRange`, `TIME_RANGE_PRESETS`); import it from there.
- `useGlobalScopeDefaults({ timeRange, refreshSeconds })` registers a page's own defaults (a dashboard's saved range). They apply only while the URL has no value.
- The default environment is the user's own (navigation preferences) or else the organization's (`isDefault` on an environment). Plugins report them with `useReportDefaultEnvironment`, so the shell imports neither.
- Pausing (the freshness marker, or an absolute range) stops the refresh tick and buffers signal-driven query invalidations until you resume.

## Page context and breadcrumbs

```tsx
useBreadcrumbLabel({
  routeId: catalogRoutes.routes.systemDetail.id,
  label: system?.name,
});
```

The static `ia.label` shows until the runtime label is known. `useBreadcrumbInsert({ crumbs })` adds crumbs between the IA trail and the current page; the system page uses it for Systems > group > system, naming the first of the system's groups by browse order. Inserted crumbs sit right after the root crumb, also on deeper routes. A crumb can carry `more` (label and target pairs), which the shell renders as a "+N" popover; the group crumb links to the Systems list filtered with `?group=<id>` and lists the other groups there. `usePageContext()` returns the current route id, params and breadcrumb trail; `useDeclarePageSubjects()` names the objects a page shows (each may carry a short `summary` line such as "down since 13:48 · INC-208 investigating"), for page-aware features such as the Assistant, which sends the whole page context with each chat turn (see [Internal chat](/checkstack/developer-guide/ai/chat/#the-assistant-panel-sends-the-current-page)). `useCrossAreaLink()` builds link props that make the target page offer "Back to <this page>".

## Kiosk mode

On a route with `kiosk: true` (and on Home), `?kiosk` renders the page without sidebar, top bar or breadcrumbs, in a dark theme that is not saved (`<ThemeProvider forcedTheme="dark">`). A thin strip shows the app mark, a clock and the freshness marker. Esc leaves kiosk mode and the cursor hides after 3 seconds without movement. Pages read `useKioskMode()` to switch to their wall layout.

## Starred and Recent

The navigation plugin (`navigation-common`, `-backend`, `-frontend`) stores each user's starred items, recent visits and default environment. The frontend records a visit when a route that declares `recent` settles, renders the sidebar band and adds the star toggle to the breadcrumb row. Domain plugins decorate resource items through `NavItemDecoratorSlot`. The palette lists Recent items through `PaletteResultsSlot`. Resource items are shown only while the user can still read them: `listStarred` and `listRecent` check read access per resource type against the owning plugin's `ResourceResolver` (which must set `readAccessRuleId`) and omit anything unreadable, deleted or of a type with no resolver, so a revoked grant never keeps leaking a stored name. See the AI guidance `navigation.starring` for the agent side. It also owns the opt-in findability telemetry: a headless recorder that listens to the generic findability event bus only while an admin has turned it on (see [Findability events](/checkstack/developer-guide/frontend/findability-events/)).
