---
title: "Migrating a plugin to IA routes"
description: "Update a frontend plugin written against the old createRoutes and nav.group API to IA placements, mounts and legacy redirects."
---

Checkstack's routes moved from per-plugin URL prefixes and plugin-chosen sidebar groups to an information architecture (IA) declared as data. Already-built plugins keep loading, but source that sets `nav.group` no longer typechecks and `bun run check:ia` fails until each route declares an IA placement. This guide walks through the update for one plugin.

## What changed

| Before | After |
|--------|-------|
| Every route served under `/<pluginId>/...` | Still the default; core plugins may use a reserved `mount` such as `/systems` or `/settings` |
| `nav.group`, `nav.label`, `nav.order` picked the sidebar section | `ia.parent`, `ia.label`, `ia.order` on the route spec in the common package |
| `title` on the frontend route | `ia.label` (`title` is deprecated) |
| `standalone: true` | `chrome: "none"` |
| `NavGroups` constants | `IaNodes` constants from `@checkstack/common` |
| Hard-coded `"/my-plugin/..."` strings | `resolveRoute(myPluginRoutes.routes.x)` everywhere, including backends |
| Renamed paths simply broke old links | `legacy: [...]` on the route spec redirects old URLs |

`RouteDefinition` gained `fullPath`, `ia` and `legacy`. `resolveRoute` and `routeFullPath` now return `fullPath`, so callers that already used them need no change.

## Step 1: add IA placements in the common package

Turn each bare path into a `RouteSpec`:

```ts
// before
export const myPluginRoutes = createRoutes("my-plugin", {
  home: "/",
  detail: "/item/:itemId",
});

// after
import { createRoutes, IaNodes } from "@checkstack/common";

export const myPluginRoutes = createRoutes("my-plugin", {
  home: {
    path: "/",
    ia: { parent: IaNodes.settingsPlatform, label: "My plugin" },
  },
  detail: {
    path: "/item/:itemId",
    ia: { parentRoute: "my-plugin.home", label: "Item" },
  },
});
```

Pick the parent node by what the user does on the page (see [Information architecture](/checkstack/developer-guide/frontend/information-architecture/)). Most third-party plugins belong in `settingsPlatform` or `settingsOrganization`. Use `parentRoute` for detail, create and edit pages, and `{ exempt: "public", reason: "..." }` only for anonymous pages.

Keep your plugin's default mount. Reserved nouns are for core plugins only, and `createRoutes` throws if you claim one.

## Step 2: slim down `nav` in the frontend plugin

```tsx
// before
import { NavGroups } from "@checkstack/frontend-api";

{
  route: myPluginRoutes.routes.home,
  load: () => import("./pages/HomePage").then((m) => ({ default: m.HomePage })),
  title: "My Plugin",
  accessRule: myPluginAccess.read,
  nav: { group: NavGroups.platform, icon: Boxes, order: 3 },
}

// after
{
  route: myPluginRoutes.routes.home,
  load: () => import("./pages/HomePage").then((m) => ({ default: m.HomePage })),
  accessRule: myPluginAccess.read,
  nav: { icon: Boxes },
}
```

`nav` now only holds `icon`, `accessRule`, `manageCapability` and `isVisible`. Keep `manageCapability` exactly as it was: `bun run check:manage-capabilities` still checks it against the backend.

> [!NOTE]
> `group`, `label` and `order` are gone from the `nav` type, so new code that sets them no longer compiles. An already-built plugin that still sets `nav.group` and no `ia` keeps showing in the sidebar for one minor release, with a console warning: the registry maps the old group to an IA node (`Monitoring` to Monitors, `Response` to Incidents, `Telemetry` to Explore, `Automation & AI` to Automations, `Settings` to Settings: Organization, everything else to Settings: Platform). Treat that as a transition aid only.

## Step 3: replace hard-coded paths

Search your plugin for string paths and resolve them instead:

```bash
grep -rnE "[\"'\`]/my-plugin(/|[\"'\`])" plugins/my-plugin-*/src
```

```ts
// before
navigate(`/my-plugin/item/${item.id}`);

// after
navigate(resolveRoute(myPluginRoutes.routes.detail, { itemId: item.id }));
```

Do the same in backend code that builds links (notification actions, OAuth return URLs, emails).

## Step 4: keep old URLs alive when a path changes

If you rename a path, list the old one so bookmarks and links in sent notifications keep working:

```ts
detail: {
  path: "/items/:itemId",
  ia: { parentRoute: "my-plugin.home", label: "Item" },
  legacy: ["/my-plugin/item/:itemId"],
},
```

Legacy paths are absolute. They must contain every param of the canonical path. The redirect keeps the query string and hash and replaces the history entry. When the target depends on the query, use a function redirect in `createFrontendPlugin({ redirects: [...] })` instead (see [Frontend routing](/checkstack/developer-guide/frontend/routing/#legacy-urls)).

## Step 5: verify

```bash
bun run check:ia
bun run check:manage-capabilities
bun run typecheck
```

`check:ia` lists every gap with the route id and a hint. Common findings are a missing `ia`, a label in title case ("My Plugin" instead of "My plugin") and a `parentRoute` that names a route id that does not exist.
