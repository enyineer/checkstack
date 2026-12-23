---
title: "Frontend routing"
description: "Define plugin routes with createRoutes, place them in the information architecture, resolve links and keep old URLs working."
---

A frontend plugin's routes are data: a `*-common` package declares every path once with `createRoutes`, together with where the page sits in the information architecture (IA) and which old URLs it replaces. The frontend plugin attaches pages to those definitions, and the shell derives the sidebar, breadcrumbs, redirects and the `check:ia` audit from the same data. See [Information architecture](/checkstack/developer-guide/frontend/information-architecture/) for the tree itself and [Migrating a plugin to IA routes](/checkstack/developer-guide/frontend/ia-migration/) if you maintain a plugin written against the old API.

## Define routes in the common package

`createRoutes({ plugin, routes, mount? })` takes your `pluginMetadata` and a map of route names to a `RouteSpec` (`{ path, ia, legacy? }`). `ia` is required:

```ts
// your-plugin-common/src/routes.ts
import { createRoutes, IaNodes } from "@checkstack/common";

export const yourPluginRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    home: {
      path: "/",
      ia: {
        parent: IaNodes.explore,
        label: "Your plugin",
        icon: "Boxes",
        keywords: ["example"],
      },
      legacy: ["/your-plugin/overview"],
    },
    detail: {
      path: "/items/:itemId",
      ia: { parentRoute: "home", label: "Item" },
    },
  },
});
```

- `path` is relative to the plugin's **mount**. Without a `mount` option the mount is `/<pluginId>`, so `home` above serves `/your-plugin` and `detail` serves `/your-plugin/items/:itemId`.
- `ia` places the page in the IA. It is required for every route (a missing `ia` is a type error) and typed: a listed page must name its `icon`, and `parentRoute` is checked against the keys of the same call. The shapes are described below.
- `legacy` lists absolute old paths that redirect to this route. Every param of the canonical path must appear in each legacy path.

Every definition carries `id` (`"your-plugin.home"`), `pluginId`, `path` (relative), `fullPath` (mounted, absolute), `params`, `ia` and `legacy`.

### IA placement

```ts
// A page under an IA node, shown in the sidebar (or settings nav).
// `icon` is any Lucide icon name and is required for a listed page.
{ parent: IaNodes.monitors, label: "Health checks", icon: "HeartPulse", order: 0 }

// Same, but not listed as a child entry (reachable by link only). No icon.
{ parent: IaNodes.settingsPersonal, label: "Notifications inbox", listed: false }

// A child page (detail, create, edit) whose breadcrumb runs through another
// route. Name a key of the same createRoutes call...
{ parentRoute: "config", label: "Health check" }
// ...or, for a route of another plugin or call, the route itself.
{ parentRoute: catalogRoutes.routes.systemDetail, label: "Health check" }

// Outside the app IA: public pages and sign-in flows.
{ exempt: "public", reason: "Anonymous status page" }
```

Labels are glossary names in sentence case ("Health checks", not "Health Checks"); `check:ia` enforces this, with an allowlist for proper nouns and acronyms such as SLO, API, GitOps.

### Mounts and reserved nouns

Core plugins that own a top-level noun pass a `mount`:

```ts
export const sloRoutes = createRoutes({
  plugin: pluginMetadata,
  mount: "/slos",
  routes: {
    overview: {
      path: "/",
      ia: { parent: IaNodes.monitors, label: "SLOs", icon: "Target", order: 1 },
    },
    detail: { path: "/:sloId", ia: { parentRoute: "overview", label: "SLO" } },
  },
});
```

The reserved nouns (`/systems`, `/health-checks`, `/settings`, ...) are listed in `RESERVED_MOUNT_NOUNS` (`core/common/src/ia.ts`). A plugin bundled with Checkstack may mount under one; a plugin installed at runtime may only use its default `/<pluginId>` mount, and the plugin registry rejects its routes otherwise. `mount` is typed as `/<pluginId>` or a reserved noun, and `createRoutes` throws on any other mount at runtime. A plugin that serves pages under two mounts (for example `/notifications` and `/settings`) calls `createRoutes` once per mount and combines the results with `mergeRoutes(a, b)`.

> [!IMPORTANT]
> Plugins outside the core tree never claim a reserved noun. They live under `/<pluginId>` and place their pages in the IA with `ia.parent`, picking the feature node by what the user does on the page (`IaNodes.explore`, `IaNodes.monitors`, ...). A configuration page is never a route under a settings node: declare it once with `defineSettingsPage` and derive its routes with `settingsRouteMap`, so it shows in the settings area. `bun run check:ia` rejects a listed route whose `ia.parent` is a settings node.

## Attach pages in the frontend plugin

Each route declares a `load` thunk that imports its page module. The framework code-splits the page and wraps it in a Suspense boundary plus a per-plugin error boundary. Plugins do not call `React.lazy` themselves.

```tsx
// your-plugin-frontend/src/index.tsx
import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  yourPluginRoutes,
  pluginMetadata,
  yourPluginAccess,
} from "@checkstack/your-plugin-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: yourPluginRoutes.routes.home,
      load: () => import("./pages/HomePage").then((m) => ({ default: m.HomePage })),
      gate: { anyRule: [yourPluginAccess.read] },
    },
    {
      route: yourPluginRoutes.routes.detail,
      load: () => import("./pages/DetailPage").then((m) => ({ default: m.DetailPage })),
      gate: { anyRule: [yourPluginAccess.read] },
    },
  ],
});
```

Every route takes a required `gate`: one serializable value that guards the page, shows or hides its sidebar entry and decides whether the command palette offers it. See [Access gating](/checkstack/developer-guide/frontend/access-gating/) for the gate clauses.

> [!NOTE]
> A route may instead provide an eager `element: <Page />` (mutually exclusive with `load`). Reserve this for the rare page that must paint without a chunk fetch, such as the login page on the unauthenticated critical path.

`chrome` controls the shell around the page: `"app"` (default, sidebar and header), `"minimal"` (sign-in, sign-up and onboarding: only the brand mark above the page, which renders in the same `<main>` the skip link targets; `core/frontend/src/minimal-chrome.test.ts` keeps every auth-flow route on it) or `"none"` (no shell at all, for kiosk and public views).

### One page on several routes

When two routes render the same page (a list, and the same list with a row
selected), pass them ONE shared `load` function. The shell builds one page
component per distinct `load`, so moving between the routes keeps the page
mounted, with its pagination, date range and scroll. Two inline loaders make
React remount the page on every click. `scripts/shared-page-loader.test.ts`
fails when two routes load the same page export inline.

```tsx
const loadHistoryPage = () =>
  import("./pages/HistoryPage").then((m) => ({ default: m.HistoryPage }));

routes: [
  { route: myRoutes.routes.history, load: loadHistoryPage, gate },
  { route: myRoutes.routes.historyRun, load: loadHistoryPage, gate },
],
```

Navigating between them, keep the query string (`navigate({ pathname, search })`)
when it holds the page's filters.

## Sidebar navigation

The sidebar is built from the IA, not from plugin-chosen groups. A route appears in the sidebar when its `ia` is a listed `parent` placement and its gate admits the caller. Its section is the IA node (`Systems`, `Monitors`, `Incidents`, `Explore`, `Automations`, `Settings: Personal`, `Settings: Organization`, `Settings: Platform`), its label is `ia.label`, its icon is `ia.icon` and its position is `ia.order`. There is no separate `nav` object.

The route's `gate` is the only visibility rule. The sidebar filters entries with the same evaluator the route guard uses (`evaluateGate`), hides sections whose entries are all filtered out, and renders a section with a single entry flat. Visitors who are not signed in are default deny: only a `{ public: true }` gate (or a rule the Anonymous role holds) shows an entry to them. The same evaluator drives the settings nav and the command palette's page results, and the Settings entry itself is hidden when the visitor can open no settings page. The `Settings: Platform` section starts collapsed; an explicit expand or collapse is persisted per browser.

Active state follows the IA: the sidebar matches the current URL to a route, then walks up `parentRoute` links to the nearest listed ancestor. A health-check edit page (`parentRoute: "config"`) keeps **Health checks** highlighted, whatever its URL looks like.

### One entry per feature

Give a feature one sidebar entry. Do not add a second "Manage X" entry next to a read-only "X" entry: list the landing route only and let that page adapt to the caller (incidents and maintenance render the management table for managers and a read-only overview for everyone else).

## Settings pages synthesize their routes

A configuration page is not a route spec. You declare a settings descriptor with `defineSettingsPage` and the routes (the page at `/settings/` plus its id, for example `/settings/secrets`, a section deep link such as `/settings/access/:section`, dedicated section pages and sub-pages) are derived from it, together with their IA placement, label, icon, order, keywords, legacy paths and gate. In the common package, expose them with `settingsRouteMap`:

```ts
// your-plugin-common/src/routes.ts
import { mergeRoutes, createRoutes, settingsRouteMap } from "@checkstack/common";
import { yourPluginSettingsPage } from "./settings";

export const yourPluginRoutes = mergeRoutes(
  createRoutes({
    plugin: pluginMetadata,
    routes: { /* non-settings routes */ },
  }),
  settingsRouteMap(yourPluginSettingsPage),
);
```

Call sites keep writing `yourPluginRoutes.routes.<key>`, with typed params. The keys come from the descriptor (`routes.page`, `routes.section`, `section.route.key`, `subRoutes[].key`); see [Settings descriptors](/checkstack/developer-guide/frontend/settings/). A plugin with only a settings page writes `export const yourPluginRoutes = settingsRouteMap(yourPluginSettingsPage);`.

## Resolve links

Never hard-code a path. Resolve it from the definition:

```tsx
import { resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";

resolveRoute(catalogRoutes.routes.groups);
// "/systems/groups"

resolveRoute(catalogRoutes.routes.systemDetail, { systemId: "abc-123" });
// "/systems/abc-123"
```

`resolveRoute` returns the mounted `fullPath` with params filled whole-segment. Backends use the same call for links they put in notifications or redirects (for example the notification OAuth callback lands on `resolveRoute(notificationRoutes.routes.settings)`).

## Legacy URLs

Old URLs keep working through client-side redirects that the shell registers before its catch-all route. The redirect uses `replace`, so the old URL does not stay in history, and it preserves the query string and hash.

- A plain rename is a `legacy` entry on the route spec (shown above).
- When the target depends on the query string (an old `?tab=` that now maps to separate pages), declare a function redirect on the plugin:

```ts
createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [/* ... */],
  redirects: [
    {
      from: "/auth/settings",
      to: ({ search }) =>
        search.get("tab") === "teams" ? "/settings/access/teams" : "/settings/access",
    },
  ],
});
```

Function redirects win over a `legacy` entry for the same old path. A canonical path always wins over any legacy path.

## Registry validation

The host registers your plugin's routes. It validates the whole route table before it changes anything and refuses the plugin with a `RouteConflictError` on:

- two routes with the same full path,
- a legacy path that shadows a canonical path,
- two routes claiming the same legacy path,
- a route whose `pluginId` does not match the plugin that registers it.

## Checks

```bash
bun run check:ia                    # every route has a valid IA placement
bun run check:manage-capabilities   # gates of team-scopable surfaces match the backend
```

`check:ia` reports unknown placements, parent cycles, duplicate and shadowed paths, invalid mounts, labels that are not sentence case, and every `/config` path.
