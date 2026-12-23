---
title: "Migrating a plugin to IA routes"
description: "Update a frontend plugin written against the old createRoutes, nav and accessRule API to IA placements, gates, synthesized settings routes and legacy redirects."
---

Checkstack's routes moved from per-plugin URL prefixes and plugin-chosen sidebar groups to an information architecture (IA) declared as data. Source that sets `nav`, `accessRule`, `manageCapability`, `title` or `standalone` no longer typechecks, and a route without an `ia` placement or a `gate` is a type error. This guide walks through the update for one plugin.

## What changed

| Before | After |
|--------|-------|
| Every route served under `/<pluginId>/...` | Still the default; core plugins may use a reserved `mount` such as `/systems` or `/settings` |
| `nav.group`, `nav.label`, `nav.order` picked the sidebar section | `ia.parent`, `ia.label`, `ia.order` on the route spec in the common package |
| `title` on the frontend route | `ia.label` (`title` was removed) |
| `nav.icon` | `ia.icon` (a Lucide icon name) on every listed placement |
| `accessRule`, `manageCapability`, `nav.accessRule`, `nav.isVisible` | One required `gate` on the route |
| A hand-written route spec for each settings page | The settings descriptor synthesizes it (`settingsRouteMap`) |
| `standalone: true` | `chrome: "none"` (`standalone` was removed) |
| `NavGroups` constants | `IaNodes` constants from `@checkstack/common` (`NavGroups` was removed) |
| Hard-coded `"/my-plugin/..."` strings | `resolveRoute(myPluginRoutes.routes.x)` everywhere, including backends |
| Renamed paths simply broke old links | `legacy: [...]` on the route spec redirects old URLs |

`RouteDefinition` gained `fullPath`, `ia` and `legacy`. `resolveRoute` and `routeFullPath` now return `fullPath`, so callers that already used them need no change.

## Step 1: add IA placements in the common package

Turn each bare path into a `RouteSpec`:

```ts
// before
export const myPluginRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    home: "/",
    detail: "/item/:itemId",
  },
});

// after
import { createRoutes, IaNodes } from "@checkstack/common";

export const myPluginRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    home: {
      path: "/",
      ia: { parent: IaNodes.explore, label: "My plugin", icon: "Boxes" },
    },
    detail: {
      path: "/item/:itemId",
      ia: { parentRoute: "home", label: "Item" },
    },
  },
});
```

Pick the parent node by what the user does on the page (see [Information architecture](/checkstack/developer-guide/frontend/information-architecture/)). A feature page goes under a feature node (`explore`, `monitors`, ...). A configuration page is a settings page: declare it with `defineSettingsPage` (Personal when every signed-in user may open it, Organization or Platform when a manage rule gates it) and derive its routes with `settingsRouteMap`, never a listed route under a settings node (`bun run check:ia` rejects that). Use `parentRoute` (a key of the same `createRoutes` call) for detail, create and edit pages, and `{ exempt: "public", reason: "..." }` only for anonymous pages.

Keep your plugin's default mount. Reserved nouns are for core plugins only, and `createRoutes` throws if you claim one.

## Step 2: replace `nav`, `accessRule` and `manageCapability` with a gate

```tsx
// before
{
  route: myPluginRoutes.routes.home,
  load: () => import("./pages/HomePage").then((m) => ({ default: m.HomePage })),
  title: "My Plugin",
  accessRule: myPluginAccess.read,
  manageCapability: { objectType: myPluginResourceTypes.item },
  nav: { group: NavGroups.platform, icon: Boxes, order: 3 },
}

// after
{
  route: myPluginRoutes.routes.home,
  load: () => import("./pages/HomePage").then((m) => ({ default: m.HomePage })),
  gate: { procedure: MyPluginApi.contract.listItems },
}
```

Map the old fields like this:

| Old | New gate |
| --- | --- |
| `accessRule: r` | `{ anyRule: [r] }` |
| `accessRule` + `manageCapability` | `{ procedure: <the procedure the page calls> }`, which derives the rule and the team capability from the contract |
| `nav.isVisible: ({ isAuthenticated }) => isAuthenticated` | `{ signedIn: true }` |
| `isVisible` over several rules or teams | `{ any: [...] }` / `{ all: [...] }` of the clauses |
| No rule, open to everyone | `{ public: true }` |

The icon moved to the common package (`ia.icon`). `group`, `label` and `order` are gone from the frontend route, and so are `title`, `standalone`, `nav`, `accessRule` and `manageCapability`.

> [!IMPORTANT]
> Where the old route guard and the old sidebar entry disagreed, the new gate follows the sidebar entry: what a person is shown is what they can open.

### Settings pages

A route that served a settings page is deleted. Move its keys, legacy paths and sub-pages into the descriptor (`routes`, `section.route`, `subRoutes`, `iconName` becomes `icon`), replace the `SettingsGate` fields with a `Gate`, and expose the routes with `settingsRouteMap`. See [Settings descriptors](/checkstack/developer-guide/frontend/settings/).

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
  ia: { parentRoute: "home", label: "Item" },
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

`check:ia` lists every gap with the route id and a hint. Common findings are a label in title case ("My Plugin" instead of "My plugin") and a duplicate or shadowed path. A missing `ia`, a missing `icon`, a missing `gate` and a `parentRoute` that is not a key of the call are caught by the compiler.
