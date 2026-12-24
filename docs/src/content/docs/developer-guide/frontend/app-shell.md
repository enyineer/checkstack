---
title: "App shell"
description: "The app shell: sidebar, top bar, scrolling, breadcrumbs, global scope, page context, kiosk mode and the slots plugins fill."
---

The app shell is the chrome around every `chrome: "app"` page: the sidebar, the top bar, the breadcrumb row and an optional right-hand panel. It lives in `core/frontend` and knows no domain plugin. Plugins fill it through slots defined in `@checkstack/frontend-api`, and pages talk to it through a few hooks: `useGlobalScope()`, `useBreadcrumbLabel()`, `usePageContext()` and `useKioskMode()`.

## Shell slots

| Slot | Context / metadata | Use it for |
|---|---|---|
| `ShellHeadlessSlot` | none | Headless components mounted once (synchronizers, guards, mention registrars). Also mounted in kiosk mode. |
| `AppBannerSlot` | none | Global banners above the whole app chrome (the announcement plugin fills it with the announcement banner; a maintenance-mode or license notice would too). The shell imports no plugin. |
| `TopBarSearchSlot` | none | The command palette trigger. |
| `TopBarScopeSlot` | metadata `{ kind: string }` (open; `"environment"` is the built-in) | Global scope controls a domain plugin owns (catalog's environment picker). |
| `TopBarActionsSlot` | metadata `{ position: "notifications" \| "account", order? }` | The bell and the account menu. |
| `ShellRightPanelSlot` | context `{ onClose, presentation, collapsed, setCollapsed }`, metadata `{ id, label, shortcut?, hideToggle?, gate?, keepParams?, mobilePresentation? }` | Page-aware right-hand panels. The panel's scroll area carries `PANEL_SCROLL_ATTRIBUTE`: find it with `closest()` to scroll your panel, for example back to its top. |
| `PaletteResultsSlot` | context `{ query, onResults }` | Headless client-side sources of command palette rows (the navigation plugin's Recent items). Rows lead while the query is empty. |
| `SidebarTopBandSlot` | context `{ mode, onNavigate? }` | The band above the level-1 entries. |
| `SidebarModeSlot` | context `{ mode: "docked" \| "drawer", onNavigate?, backTo }`, metadata `{ pathPrefix, label }` | A sidebar mode: while the URL is under `pathPrefix` the filler replaces the app sidebar's contents. It renders its own "Back to" link using `backTo`. The settings plugin fills it for `/settings`. |
| `IaBadgeSlot` | context `{ mode }`, metadata `{ node }` | A live badge on a level-1 entry. The triage plugin fills it for Home (unacknowledged systems in the user's scope). |
| `AppStatusSlot` | context `{ reportStatus }` | Headless: report the worst status the user can see; drives the live favicon. The triage plugin reports `getIssueCount().worstStatus`. |
| `HomeSectionSlot` | context `{ collapsed, setCollapsed }`, metadata `{ id, title, order?, gate?, band?, hideable?, pageTitle?, fallback? }` | A section of Home (`/`), in the top band or the collapsible lower band. See [extension points](/checkstack/developer-guide/frontend/extension-points/). |
| `HomeTopSlot` | metadata `{ order? }` | A one-time card right under Home's title (the welcome tour). |
| `HomeVerdictWarningSlot` | metadata `{ order? }` | A warning chip in Home's verdict bar. |
| `UserMenuItemsSlot` | metadata `{ order? }` | An entry of the account menu. See [extension points](/checkstack/developer-guide/frontend/extension-points/). |
| `ForeignSignalsSlot` | metadata `{ signals }` | Refresh your queries when another plugin's signal fires. See [query invalidation](/checkstack/developer-guide/frontend/query-invalidation/). |
| `NavItemDecoratorSlot` | context `{ resourceType, resourceId, siblingIds }`, metadata `{ resourceType }` | A status glyph before a Starred / Recent resource. `siblingIds` lists every item of that type in the band, so a decorator issues one shared bulk read instead of one per row. The health-check plugin fills it for `catalog.system`. |
| `PageActionsSlot` | none | Small actions next to the page title. |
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

## Page context and breadcrumbs

```tsx
useBreadcrumbLabel({
  routeId: catalogRoutes.routes.systemDetail.id,
  label: system?.name,
});
```

The static `ia.label` shows until the runtime label is known. `useBreadcrumbInsert({ crumbs })` adds crumbs between the IA trail and the current page; the system page uses it for Systems > group > system, naming the first of the system's groups by browse order. Inserted crumbs sit right after the root crumb, also on deeper routes. A crumb can carry `more` (label and target pairs), which the shell renders as a "+N" popover; the group crumb links to the Systems list filtered with `?group=<id>` and lists the other groups there. `usePageContext()` returns the current route id, params and breadcrumb trail; `useDeclarePageSubjects()` names the objects a page shows (each may carry a short `summary` line such as "down since 13:48 · INC-208 investigating"), for page-aware features such as the Assistant, which sends the whole page context with each chat turn (see [Internal chat](/checkstack/developer-guide/ai/chat/#the-assistant-panel-sends-the-current-page)). `useCrossAreaLink()` builds link props that make the target page offer "Back to <this page>".

## Layout

- **Sidebar.** Starred and Recent at the top (`SidebarTopBandSlot`), then the seven level-1 entries from `IA_LEVEL1`, then Settings at the bottom. The active root lists its children. Every group with children shows a chevron (`useDisclosure`, so `aria-expanded` and `aria-controls` are real); the active group starts open but can be folded. Below 1280px it collapses to an 88px rail where each item shows its icon above its label, with a flyout for the children; `[` toggles the mode and the choice is kept per browser. The mobile drawer reuses the docked list. Level-1 entries carry live badges from `IaBadgeSlot`. A badge renders through `NavBadge` from `@checkstack/ui` (status glyph plus a monospace count in the status color, a lone glyph on the rail), so every entry looks the same; `scripts/nav-badge-style.test.ts` fails on a badge filler that does not. Starred rows can be reordered with a drag handle (pointer or keyboard: focus the handle, press Space, move with the arrow keys, press Space to drop); rows jump instead of sliding when the user prefers reduced motion.
- **Settings mode.** Under `/settings` the sidebar's contents are replaced by the settings navigation, like the settings of Linear or GitHub: a **Back to app** link on top (it returns to the last location outside Settings, kept in session storage, falling back to Home), the settings search, then the Personal / Organization / Platform page list and the About link. The shell never imports the settings plugin: it resolves the mode from the URL with `resolveSidebarMode` and renders whatever fills `SidebarModeSlot` (the settings plugin fills it with `pathPrefix: "/settings"`). The mode is always drawn docked at 224px, even when the rail is the saved preference, because a flat list of fifteen pages needs its labels; the saved docked or rail choice is untouched and applies again outside Settings (`[` still toggles it, it only has no visible effect inside Settings). In the mobile drawer the settings list replaces the app list, and the settings search sits at the top of the page body. When the mode changes, focus moves to the page, because the link that caused the change has unmounted. The change has no transition, so there is nothing to disable on low-power devices.
- **Navigation columns.** A page shows at most two persistent navigation columns: the sidebar (app or settings mode) and one more, an editor's section index or a page-level index. Each carries `data-nav-column`; every other `<nav>` or `<aside>` carries `data-nav-ok` with the reason. `scripts/nav-columns-tagged.test.ts` fails on an untagged element, and `core/e2e/tests/nav-depth.spec.ts` counts the visible columns and body tab rows on every settings page at 1440 and 1920px. A page has one tab row: use `SegmentedControl` for a second level of choice inside a tab.
- **Top bar.** On every app page: search (`TopBarSearchSlot`), the freshness marker, the environment picker (`TopBarScopeSlot`) and the time range (each only where the route declares it in `scope`), one toggle per right-hand panel, then notifications and the account menu (`TopBarActionsSlot`).
- **Breadcrumb row.** Built from the IA tree, never from history. It shows from the third level on, and on a narrow screen it folds to one link to the page above. A page at the first or second level has no row. A link that crosses areas can carry a "Back to" origin in history state.
- **Page actions.** `PageActionsSlot` adds small actions next to the page title (the star toggle). It is empty on a page without an object: not found, access denied, an error.
- **Right panel.** `ShellRightPanelSlot` panels (the Assistant) open in a column beside the page from `md` up and as a modal sheet over the page below `md`; the open panel is kept in the URL as `?panel=<id>`. The shell carries the open panel (and any params the panel lists in `keepParams`, such as the tour's `chapter`) to the next page until the user closes it, so navigating does not close a panel; Back and Forward restore history as it was, and closing removes the panel's own params too. A panel that talks ABOUT the page (the tour) declares `mobilePresentation: "bottom-dock"`: below `lg` the shell shows it as an opaque, non-modal card docked to the bottom edge (no backdrop, at most 45% of the viewport, clear of the safe area, page padded by `--shell-bottom-dock` so nothing hides behind it), with a header that collapses it to one row. The panel stays mounted and receives `presentation`, `collapsed` and `setCollapsed` in its context, and renders only a one-line summary while collapsed. The default `"sheet"` keeps the modal sheet. Features ask the shell to show a sidebar entry through `useShellNavigation().revealNavEntry({ anchor })` (opens the mobile drawer, unfolds the group); the shell implements it in `App.tsx` and `Sidebar.tsx`. A panel that declares a `gate` in its metadata gets its toggle, shortcut and body only for users who pass it.
- **Landing pages.** `/monitors`, `/explore` and `/settings` are shell pages that list the child pages the user can open, with counts from `IaLandingStatSlot` where a plugin contributes a cheap one.

The chrome starts with a **Skip to content** link to the focusable `<main>` (`MAIN_CONTENT_ID`). `PageHeader` renders the page title as the page's only `h1` (sections are `h2`, and Markdown demotes a content `#` heading to `h2`); a page outside `PageLayout`, such as a minimal-chrome auth card, passes `as="h1"` to `CardTitle`. `scripts/single-page-h1.test.ts` and `core/frontend/src/skip-link.test.ts` guard both.

## Scrolling contract

What scrolls the page depends on the width, and the CSS is the single source of truth for it:

| Width | Shell | Scrolls the page | Top bar | Sidebar |
| --- | --- | --- | --- | --- |
| Below `md` (under 768px) | `min-h-dvh`, no clipping | the **document** | `position: sticky`, opaque, pinned under the top safe-area inset | drawer (a sheet) |
| `md` to `lg` (768px to 1023px) | `min-h-dvh`, no clipping | the **document** | same | docked rail, `sticky`, one screen tall, scrolls its own list |
| `lg` and up (1024px) | fixed frame (`lg:h-dvh lg:overflow-hidden`) | `<main>` (`lg:overflow-y-auto`) | above `<main>`, outside the scroller | docked, fixed |

Mobile browsers only collapse their toolbars, support tap-the-status-bar-to-top, pull-to-refresh and reliable back/forward scroll restoration when the document scrolls, so phones and tablets (including iPad portrait, 768 to 834px) get document scrolling. Kiosk mode keeps a fixed frame with an inner scroller at every width (it is a wall display).

The rest of the contract follows from that:

- **`--shell-top-offset`** (`core/frontend/src/index.css`) is the pinned top bar's bottom edge below `lg` (the top safe-area inset plus 3.5rem) and `0px` from `lg` up. A sticky sub-header inside a page pins below the bar with `top-[var(--shell-top-offset,0px)]` (exported as `SHELL_STICKY_TOP_CLASS`); `html` carries the same value as `scroll-padding-top`, so `scrollIntoView`, `#anchor` jumps and focus never land under the bar. A surface that is its own scrollport (`Sheet`, `Dialog`) resets the variable to `0px`. `scripts/shell-sticky-top.guard.test.ts` fails on a page-level `sticky top-*` that does not use it; a sticky that is right as is (inside its own `overflow-auto` box, or shown only from `lg`) carries a `shell-sticky-ok: <reason>` comment.
- **`--shell-bottom-offset`** is the height that a bar pinned to the bottom of the page covers. Whatever scrolls the page keeps that much free (`scroll-padding-bottom`), so a control you tab or jump to never lands under a save bar. `EditorSaveBar` and a `SchemaForm` with a sticky save bar set it; with several bars on a page the tallest counts. A `sticky bottom-0` bar of your own does it with `const barRef = useShellBottomBar()` and `<div ref={barRef} className="sticky bottom-0 ...">`. `scripts/shell-bottom-bar.guard.test.ts` fails on a pinned bar without it.
- **Top safe-area inset, exactly once.** The shell root pads the inset at every width, so a banner above the top bar clears the notch. The pinned bar sticks at `top: env(safe-area-inset-top)` and a fixed backdrop (`shell-inset-backdrop`) fills the strip above it. The bar carries no inset padding of its own, so the inset never doubles when an instance or announcement banner renders (guarded by Playwright with an emulated 47px inset).
- **The sidebar between `md` and `lg`** is `sticky` at the inset, `100dvh` tall, and scrolls its own list; a docked right panel is pinned the same way, under the top bar.
- **The mobile drawer and dialogs** lock the page through Radix (`react-remove-scroll`); the document keeps its position and scrolls again on close.
- **Scroll restoration** is `ShellScrollRestoration` (`core/frontend/src/shell/`): it remembers every history entry's position, restores it on back/forward once lazy content is tall enough, starts a new page at the top, and keeps the scroll when only the search params change on the same path. It sets `history.scrollRestoration = "manual"`. (React Router's `<ScrollRestoration>` needs a data router and only knows the window.) The decision logic is `scroll-restoration.logic.ts`.
- **Overflow**: below `lg` `<main>` uses `overflow-x: clip`, so wide content cannot widen the document.
- **Banners** scroll away; the top bar does not.

### The shell-scroll helper

Never reach for the scroller yourself. `@checkstack/ui` exports the one helper that knows which element scrolls (it reads the marked `<main data-shell-scroll>`'s computed `overflow-y`, so it follows the CSS):

```ts
import {
  getShellScrollElement, // the element that scrolls the page right now
  getShellScrollMetrics, // { scrollTop, scrollHeight, clientHeight, viewportTop }
  getShellStickyTopInset, // pinned top bar's bottom edge below lg, 0 from lg up
  isShellAtBottom,
  scrollShellTo,
  subscribeShellScroll, // one listener for document OR <main> scrolls
  useShellScrollContainer, // { isPageScroll, getElement } for render-time branching
} from "@checkstack/ui";

const { scrollTop, viewportTop } = getShellScrollMetrics();
const readingLine = viewportTop + getShellStickyTopInset() + 120;
```

`scripts/shell-scroll.guard.test.ts` fails when frontend source calls `document.querySelector("main")`, `closest("main")`, `#main-content`, `document.scrollingElement`, `window.scrollTo`/`scrollY`, `documentElement.scrollTop`, or hand-rolls a scroll-parent search. Scrolling your own element (`list.scrollTop = ...`, `el.scrollIntoView(...)`) is fine. `EditorPage`'s section index and active-section tracking, the health check Test panel and the scroll restoration all go through the helper.

### Full-height pages

A page that fills one screen and scrolls an inner pane (the Assistant chat, the dependency map) uses `<PageLayout fillHeight>`. From `lg` up it relies on the shell's bounded height chain. Below `lg` there is no bounded chain (the document scrolls), so `fillHeight` marks the page `data-fill-height` and the shell gives its content frame a definite height of `100dvh - var(--shell-top-offset)` (a `:has([data-fill-height])` rule in `App.tsx`). The top bar stays pinned and the inner pane scrolls; the document itself does not. A custom full-height surface outside `PageLayout` does the same by hand:

```tsx
<div className="h-[calc(100dvh-var(--shell-top-offset,0px)-2rem)] lg:h-auto">
  <InnerPaneThatScrolls />
</div>
```

Do not reintroduce an inner scroller for the whole page below `lg`.

## Full-height surfaces and safe areas

Size every full-height surface (a page backdrop, a drawer, a dialog or panel max height) with the dynamic viewport: `h-dvh`, `min-h-dvh` or `max-h-[60dvh]`. Never use `h-screen`, `min-h-screen`, `max-h-screen` or a raw `vh` value. On a phone `100vh` is the viewport with the browser toolbars hidden, so the bottom of the page sits under the toolbar and the gesture bar and cannot be reached. `scripts/viewport-units.test.ts` fails on any of them in frontend source.

`index.html` sets `viewport-fit=cover`, so the page reaches under the system bars. The shell pads itself by `env(safe-area-inset-*)` (0 on desktop): the top and sides on the outer box, and the bottom through an end-of-page spacer after the routed page. A surface you pin to the bottom edge (a sticky save bar, a toast, a bottom sheet) must add the bottom inset too:

```tsx
<div className="sticky bottom-0 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
  <SaveBar />
</div>
```

`EditorPage`'s save footer, toasts, `SheetContent` and the Test drawer already do this. The boot loader (`boot-shell.ts`) mirrors the same split so the hand-off to the real shell does not jump.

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

## Freshness marker

The marker in the top bar says when the data of the page was last read ("Live", "Updated 2 min ago"). It looks only at queries the open page uses now. Queries of the shell itself, such as the notification count, are left out: the shell renders its parts inside `ShellQueries`, which marks them. When the last read of a query failed, the marker says so and offers a retry. A refused read (no access, not found) is an answer, not a failure. A page without content shows no marker.

## Kiosk mode

On a route with `kiosk: true` (and on Home), `?kiosk` renders the page without sidebar, top bar or breadcrumbs, in a dark theme that is not saved (`<ThemeProvider forcedTheme="dark">`). The content grows with the width of the screen (`useWallZoomStyle` from `@checkstack/frontend-api`: 1 up to 1280 px, at most 4), so a TV reads from across a room. Inside it, divide a viewport height by the zoom: `calc(100dvh / var(--wall-zoom, 1))`. A thin strip shows the app mark, a clock and the freshness marker. Esc leaves kiosk mode and the cursor hides after 3 seconds without movement. Pages read `useKioskMode()` to switch to their wall layout.

## Starred and Recent

The navigation plugin (`navigation-common`, `-backend`, `-frontend`) stores each user's starred items, recent visits and default environment. The frontend records a visit when a route that declares `recent` settles, renders the sidebar band and adds the star toggle next to the page title. Domain plugins decorate resource items through `NavItemDecoratorSlot`. The palette lists Recent items through `PaletteResultsSlot`. Resource items are shown only while the user can still read them: `listStarred` and `listRecent` check read access per resource type against the owning plugin's `ResourceResolver` (which carries `readAccess`, the resource's own read `AccessRule`, set by the platform from the resource definition) and omit anything unreadable, deleted or of a type with no resolver, so a revoked grant never keeps leaking a stored name. See the AI guidance `navigation.starring` for the agent side. It also owns the opt-in findability telemetry: a headless recorder that listens to the generic findability event bus only while an admin has turned it on (see [Findability events](/checkstack/developer-guide/frontend/findability-events/)).
