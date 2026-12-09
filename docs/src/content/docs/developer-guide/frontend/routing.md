---
title: "Frontend routing"
description: "Define plugin routes with createRoutes, place them in the information architecture, resolve links and keep old URLs working."
---

A frontend plugin's routes are data: a `*-common` package declares every path once with `createRoutes`, together with where the page sits in the information architecture (IA) and which old URLs it replaces. The frontend plugin attaches pages to those definitions, and the shell derives the sidebar, breadcrumbs, redirects and the `check:ia` audit from the same data. See [Information architecture](/checkstack/developer-guide/frontend/information-architecture/) for the tree itself and [Migrating a plugin to IA routes](/checkstack/developer-guide/frontend/ia-migration/) if you maintain a plugin written against the old API.

## Define routes in the common package

`createRoutes(pluginId, routes, options?)` takes a map of route names to either a bare path string or a `RouteSpec`:

```ts
// your-plugin-common/src/routes.ts
import { createRoutes, IaNodes } from "@checkstack/common";

export const yourPluginRoutes = createRoutes("your-plugin", {
  home: {
    path: "/",
    ia: {
      parent: IaNodes.settingsPlatform,
      label: "Your plugin",
      keywords: ["example"],
    },
    legacy: ["/your-plugin/overview"],
  },
  detail: {
    path: "/items/:itemId",
    ia: { parentRoute: "your-plugin.home", label: "Item" },
  },
});
```

- `path` is relative to the plugin's **mount**. Without a `mount` option the mount is `/<pluginId>`, so `home` above serves `/your-plugin` and `detail` serves `/your-plugin/items/:itemId`.
- `ia` places the page in the IA (required for every route; `bun run check:ia` fails without it). The three shapes are described below.
- `legacy` lists absolute old paths that redirect to this route. Every param of the canonical path must appear in each legacy path.

Every definition carries `id` (`"your-plugin.home"`), `pluginId`, `path` (relative), `fullPath` (mounted, absolute), `params`, `ia` and `legacy`.

### IA placement

```ts
// A page under an IA node, shown in the sidebar (or settings nav).
{ parent: IaNodes.monitors, label: "Health checks", order: 0 }

// Same, but not listed as a child entry (reachable by link only).
{ parent: IaNodes.settingsPersonal, label: "Notifications inbox", listed: false }

// A child page (detail, create, edit) whose breadcrumb runs through another route.
{ parentRoute: "healthcheck.config", label: "Health check" }

// Outside the app IA: public pages and sign-in flows.
{ exempt: "public", reason: "Anonymous status page" }
```

Labels are glossary names in sentence case ("Health checks", not "Health Checks"); `check:ia` enforces this, with an allowlist for proper nouns and acronyms such as SLO, API, GitOps.

### Mounts and reserved nouns

Core plugins that own a top-level noun pass a `mount`:

```ts
export const sloRoutes = createRoutes(
  "slo",
  {
    overview: { path: "/", ia: { parent: IaNodes.monitors, label: "SLOs", order: 1 } },
    detail: { path: "/:sloId", ia: { parentRoute: "slo.overview", label: "SLO" } },
  },
  { mount: "/slos" },
);
```

The allowed mounts are listed in `RESERVED_MOUNTS` (`core/common/src/ia.ts`): a map from a noun (`/systems`, `/health-checks`, `/settings`, ...) to the core plugin ids that may mount there. Any other plugin may only use its default `/<pluginId>` mount; `createRoutes` throws on a violation. A plugin that serves pages under two mounts (for example `/notifications` and `/settings`) calls `createRoutes` once per mount and combines the results with `mergeRoutes(a, b)`.

> [!IMPORTANT]
> Plugins outside the core tree never claim a reserved noun. They live under `/<pluginId>` and place their pages in the IA with `ia.parent` (usually `IaNodes.settingsPlatform` or `IaNodes.settingsOrganization`).

## Attach pages in the frontend plugin

Each route declares a `load` thunk that imports its page module. The framework code-splits the page and wraps it in a Suspense boundary plus a per-plugin error boundary. Plugins do not call `React.lazy` themselves.

```tsx
// your-plugin-frontend/src/index.tsx
import { Boxes } from "lucide-react";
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
      accessRule: yourPluginAccess.read,
      nav: { icon: Boxes },
    },
    {
      route: yourPluginRoutes.routes.detail,
      load: () => import("./pages/DetailPage").then((m) => ({ default: m.DetailPage })),
      accessRule: yourPluginAccess.read,
    },
  ],
});
```

> [!NOTE]
> A route may instead provide an eager `element: <Page />` (mutually exclusive with `load`). Reserve this for the rare page that must paint without a chunk fetch, such as the login page on the unauthenticated critical path.

`chrome` controls the shell around the page: `"app"` (default, sidebar and header), `"minimal"` (declared by sign-in flows; it currently renders like `"app"` and gets its reduced shell with the new app shell) or `"none"` (no shell at all, for kiosk and public views).

## Sidebar navigation

The sidebar is built from the IA, not from plugin-chosen groups. A route appears in the sidebar when it has `nav` presentation AND an `ia.parent` placement that is listed. Its section is the IA node (`Systems`, `Monitors`, `Incidents`, `Explore`, `Automations`, `Settings: Personal`, `Settings: Organization`, `Settings: Platform`), its label is `ia.label`, and its position is `ia.order`.

`nav` only carries presentation and visibility:

```ts
nav: {
  icon: Activity, // any lucide-react icon or ComponentType<{ className?: string }>
  // Defaults to the route's accessRule. Override to show the entry on a
  // broader rule than the page needs.
  accessRule: yourPluginAccess.read,
  // Team-scoped managers see the entry too (see the RLAC rules).
  manageCapability: { objectType: yourPluginResourceTypes.item },
  // Extra runtime predicate, evaluated in addition to accessRule.
  isVisible: ({ accessRules, isAuthenticated }) => isAuthenticated,
},
```

The sidebar filters entries with the same check as the page guards, hides sections whose entries are all filtered out, and renders a section with a single entry flat. Visitors who are not signed in are default deny: an entry with neither an `accessRule` nor an `isVisible` predicate is hidden from them (it usually needs an account), and a gated entry shows only when the Anonymous role holds its rule. The same check (`isNavEntryVisible`) drives the settings nav and the command palette's page results, and the Settings entry itself is hidden when the visitor can open no settings page. The `Settings: Platform` section starts collapsed; an explicit expand or collapse is persisted per browser.

Active state follows the IA: the sidebar matches the current URL to a route, then walks up `parentRoute` links to the nearest listed ancestor. A health-check edit page (`parentRoute: "healthcheck.config"`) keeps **Health checks** highlighted, whatever its URL looks like.

### One entry per feature

Give a feature one sidebar entry. Do not add a second "Manage X" entry next to a read-only "X" entry: list the landing route only and let that page adapt to the caller (incidents and maintenance render the management table for managers and a read-only overview for everyone else).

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

Inside React you can also use the `usePluginRoute()` hook, which additionally resolves a route by id string through the registry.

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

`pluginRegistry.register()` validates the whole route table before mutating anything and throws a `RouteConflictError` on:

- two routes with the same full path,
- a legacy path that shadows a canonical path,
- two routes claiming the same legacy path,
- a route whose `pluginId` does not match the plugin that registers it.

## Checks

```bash
bun run check:ia                    # every route has a valid IA placement
bun run check:manage-capabilities   # nav/route manage gates match the backend
```

`check:ia` reports missing or unknown placements, parent cycles, duplicate and shadowed paths, invalid mounts, labels that are not sentence case, and `/config` paths outside the allowlist of interim management pages.
