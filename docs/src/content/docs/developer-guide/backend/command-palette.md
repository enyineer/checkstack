---
title: "Command Palette & Search"
description: "The Command Palette provides a unified, keyboard-accessible interface for navigating the application and executing commands. Plugins can contribute both commands (actionable items with optional key…"
---

The Command Palette provides a unified, keyboard-accessible interface for navigating the application and executing commands. Plugins can contribute both **commands** (actionable items with optional keyboard shortcuts) and **searchable entities** (like systems, incidents, etc.) to the palette.

## Overview

The command palette system consists of three packages:

| Package | Purpose |
|---------|---------|
| `@checkstack/command-backend-api` | The contract plugins compile against: the `searchProviderExtensionPoint`, `CommandDefinition`, `SearchProviderDefinition`, `SearchContext` and `createFilterAccessibleIds` |
| `@checkstack/command-backend` | The plugin: provider registry and search aggregation (depend on `-api`, never on this) |
| `@checkstack/command-common` | Shared types and RPC contract |
| `@checkstack/command-frontend` | Frontend hooks for search and shortcuts |

## Registering Commands

Commands are actionable items that navigate users to specific routes. They can have keyboard shortcuts for quick access.

### Simple Command Registration

For most plugins, use the simplified `commands` API:

```typescript
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { pluginMetadata, access } from "@checkstack/my-plugin-common";
import { resolveRoute } from "@checkstack/common";
import { myRoutes } from "./routes";

// In your plugin's init phase
env.getExtensionPoint(searchProviderExtensionPoint).register({
  commands: [
    {
      id: "create",
      title: "Create Item",
      subtitle: "Create a new item",
      iconName: "Plus", // Lucide icon name
      shortcuts: ["meta+shift+n", "ctrl+shift+n"],
      route: resolveRoute(myRoutes.routes.overview) + "?action=create",
      gate: { procedure: myContract.createItem },
    },
    {
      id: "manage",
      title: "Items",
      subtitle: "View all items",
      iconName: "List",
      route: resolveRoute(myRoutes.routes.overview),
      // No gate = visible to every signed-in user, never to guests
    },
  ],
});
```

### CommandDefinition Properties

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `id` | `string` | ✅ | Local ID (stored as `<pluginId>.<id>`; a duplicate throws naming the plugin) |
| `title` | `Text` | ✅ | Display title in the palette |
| `subtitle` | `Text` | ❌ | Secondary description text |
| `iconName` | `string` | ❌ | Lucide icon name (e.g., "AlertCircle", "Wrench") |
| `shortcuts` | `string[]` | ❌ | Keyboard shortcuts (e.g., `["meta+shift+i", "ctrl+shift+i"]`) |
| `route` | `string` | ✅ | Navigation route when command is executed |
| `gate` | `Gate` | ❌ | Who may run it: the same `gate` its route declares |

Give a command the gate of the page it opens, so the palette offers it to exactly the people that page opens for:

```ts
gate: { procedure: myContract.createItem },
```

The host evaluates it like a route's gate (see [Access gating](/checkstack/developer-guide/frontend/access-gating/)): a person whose team may create or operate the item sees the command without holding the global rule. Use `{ anyRule: [...] }` only for a page no team can hold a grant on. A visitor who is not signed in gets only commands whose gate they pass; a command without a gate is hidden from them.

### Keyboard Shortcuts

Shortcuts use a cross-platform format:
- `meta` = ⌘ on Mac, Windows key on Windows
- `ctrl` = Control key
- `shift` = Shift key
- `alt` = ⌥ on Mac, Alt on Windows

For cross-platform support, define both variants:
```typescript
shortcuts: ["meta+shift+i", "ctrl+shift+i"]
```

## Registering Searchable Entities

For searchable entities (like systems, incidents, etc.), use the `providers` option. A plugin may contribute several providers; a provider id that is already registered throws, naming both plugins.

```typescript
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { pluginMetadata, myAccess } from "@checkstack/my-plugin-common";
import { resolveRoute } from "@checkstack/common";
import * as schema from "./schema";

env.getExtensionPoint(searchProviderExtensionPoint).register({
  providers: [
    {
      id: "items",
      name: "Items",
      order: 0, // Lower = appears first (default: 100, commands use 20)
      // One typed object: the query and a context that can grow.
      search: async ({ query, context: { filterAccessibleIds, limit, signal } }) => {
        const db = getDatabase(); // Your database access
        const items = await db.select().from(schema.items);
        const q = query.toLowerCase();
        const matching = items.filter(
          (item) =>
            !q ||
            item.name.toLowerCase().includes(q) ||
            item.description?.toLowerCase().includes(q)
        );

        // REQUIRED for entity results: keep only items the caller may read.
        const readable = await filterAccessibleIds({
          pluginMetadata,
          rule: myAccess.item.read,
          ids: matching.map((item) => item.id),
        });

        return matching
          .filter((item) => readable.has(item.id))
          .slice(0, limit)
          .map((item) => ({
            id: item.id, // bare id: stored as `<pluginId>.<id>`
            type: "entity" as const,
            title: item.name,
            subtitle: item.description,
            category: "Items",
            iconName: "Box",
            score: 1,
            route: resolveRoute(myRoutes.routes.detail, { itemId: item.id }),
          }));
      },
    },
  ],
});
```

Do not put a `gate` on an entity result. A gate answers for the TYPE; `filterAccessibleIds` already made the complete decision for each object (global rule, team role, private objects).

Labels (`name`, `title`, `subtitle`, `category`) are `Text`. A dotted result id must start with the contributing plugin's id; a plugin that keeps ids from before it owned the namespace declares them on the provider with `aliasNamespaces`. Anything else throws, so a plugin cannot mint results that look like another plugin's.

### SearchResult Properties

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `id` | `string` | ✅ | Unique identifier |
| `type` | `"entity" \| "command"` | ✅ | Result type |
| `title` | `Text` | ✅ | Primary display text |
| `subtitle` | `Text` | ❌ | Secondary text |
| `category` | `Text` | ✅ | Grouping label (e.g., "Systems", "Incidents") |
| `score` | `number` | ❌ | Ranking inside the provider (higher first) |
| `iconName` | `string` | ❌ | Lucide icon name |
| `route` | `string` | ❌ | Navigation route |
| `shortcuts` | `string[]` | ❌ | Keyboard shortcuts (commands only) |
| `gate` | `Gate` | ❌ | Who may see a command result; evaluated by the host and never sent to the browser. Not for entity results |

### Entity visibility

The `search` and `getCommands` endpoints are `public` and carry no contract
access rule, so the registry cannot know which entity type a result refers to.
**A provider that returns entity results must filter them itself** through the
caller-bound `filterAccessibleIds` helper on its `SearchContext`:

```typescript
export interface SearchContext {
  principal: SearchPrincipal; // anonymous | user | application | service
  locale: string; // "en" in 1.0
  limit: number; // results the palette shows per provider
  signal: AbortSignal; // aborts when the provider is too slow (5 s)
  userAccessRules: string[];
  filterAccessibleIds: (params: {
    pluginMetadata: Pick<PluginMetadata, "pluginId">;
    rule: Pick<AccessRule, "qualifiedId" | "resource" | "level">;
    ids: string[];
  }) => Promise<Set<string>>;
}
```

The registry is owned by the command plugin instance (no module-level state), and a plugin's providers are removed when it is uninstalled.

It applies the same semantics as a `listFilter` list endpoint:
users and applications get the auth service's per-object verdict (global rule
or team grant, with team-private objects hidden from outsiders), anonymous
callers see every non-private entity only when the anonymous role holds the
rule, and
service callers see everything. It fails closed on an auth-service error.

## Access Handling

A command's `gate` may name any plugin's procedure or rule, for example `{ procedure: catalogContract.listSystems }` for a third-party command that opens a catalog page. The host decides with the caller's rules and team grants, so nothing has to be repeated in the browser. When the team grants cannot be read, a command that needs one is left out.

## URL Action Parameters

When the create flow is a full-page editor with its own route (the incident plugin's `/incidents/new`), point the command at that route and skip the query parameter. To deep-link into a create dialog instead, handle a URL parameter in your frontend:

```tsx
import { useSearchParams } from "react-router";

function MyConfigPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [editorOpen, setEditorOpen] = useState(false);

  // Handle ?action=create URL parameter
  useEffect(() => {
    if (searchParams.get("action") === "create" && canManage) {
      setEditorOpen(true);
      // Clear the URL param after opening
      searchParams.delete("action");
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, canManage, setSearchParams]);

  // ...
}
```

## Complete Example: Incident Plugin

Here's how the incident plugin registers its commands:

```typescript
// incident-backend/src/index.ts
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import {
  pluginMetadata,
  incidentContract,
  incidentRoutes,
} from "@checkstack/incident-common";
import { resolveRoute } from "@checkstack/common";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { /* ... */ },
      init: async ({ /* ... */ }) => {
        // ... other initialization ...

        // Register command palette entries
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "create",
              title: "Create incident",
              subtitle: "Report a new incident affecting systems",
              iconName: "CircleExclamationPoint",
              // The full-page "Report incident" editor.
              route: resolveRoute(incidentRoutes.routes.create),
              // The gate of that route: a Responder on a system sees it too.
              gate: { procedure: incidentContract.createIncident },
            },
          ],
        });
      },
    });
  },
});
```

## Architecture Notes

### Backend Flow

1. Plugins call `register()` on the `searchProviderExtensionPoint` handle during `init`
2. The command backend aggregates all providers
3. When a search query comes in:
   - All providers are queried in parallel
   - Results are flattened and sorted by provider `order`, then by score
   - Each provider narrows its entity results to what the caller may read
     (`filterAccessibleIds`)
   - Commands are filtered by their `gate`
   - Filtered results are returned to the frontend

### Frontend Flow

1. `GlobalShortcuts` component fetches commands on mount
2. Global keyboard listeners are registered for all shortcuts
3. When the palette opens, `search("")` fetches all available items
4. As the user types, results are filtered by the query
5. Selecting a result navigates to the specified route

### Access Filtering

The backend filters, once: a provider narrows its entity results with `filterAccessibleIds`, and the host drops every command whose `gate` the caller does not pass. The browser only receives what the caller may use, so global shortcuts need no check of their own. The page behind a command still enforces its own access.
