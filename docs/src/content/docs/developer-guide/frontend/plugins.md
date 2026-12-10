---
title: "Frontend Plugin Development Guide"
description: "Scaffold a frontend plugin: React, React Router, ShadCN UI, Vite, and oRPC contract consumption."
---

## Overview

Frontend plugins provide UI components, pages, routing, and client-side services. They are built using **React**, **React Router**, **ShadCN UI**, and **Vite**.

Frontend plugins consume **oRPC contracts** defined in `-common` packages, enabling type-safe RPC communication with the backend.

## Quick Start

### 1. Scaffold Plugin with CLI

The fastest way to create a frontend plugin is using the CLI:

```bash
# Whole plugin (common + backend + frontend), no prompts
bun run create myfeature --kind full --location plugins --yes

# Only the frontend package
bun run create myfeature --kind frontend --location plugins --yes
```

Run `bun run create` without flags to be prompted for the kind, location, name and description. The command also writes one root changeset and refreshes the TypeScript references.

This will create a complete plugin structure with:
- ✅ Package configuration with React, router, and UI dependencies
- ✅ TypeScript configuration
- ✅ Contract-based API definition with typed client imports
- ✅ Example list page component with CRUD operations
- ✅ Plugin registration with routes and navigation
- ✅ Initial changeset for version management

**Generated structure:**
```text
plugins/myfeature-frontend/
├── .changeset/
│   └── initial.md              # Version changeset
├── package.json                # Dependencies
├── tsconfig.json               # TypeScript config
├── README.md                   # Documentation
└── src/
    ├── index.tsx               # Plugin entry point
    ├── api.ts                  # Contract-derived API types
    └── components/
        └── MyFeatureListPage.tsx  # Example page
```

### 2. Install Dependencies

```bash
cd plugins/myfeature-frontend
bun install
```

### 3. Customize Your Plugin

The generated plugin is a working example. Customize it for your domain:

#### Update API Types

**src/api.ts:**

The API types are imported from your common package (no derivation needed):

```typescript
import { createApiRef } from "@checkstack/frontend-api";
import { MyFeatureClient } from "@checkstack/myfeature-common";

// Re-export types for convenience
export type {
  MyItem,
  CreateMyItem,
  UpdateMyItem,
} from "@checkstack/myfeature-common";

// Use the client type from the common package
export type MyFeatureApi = MyFeatureClient;

export const myFeatureApiRef = createApiRef<MyFeatureApi>("myfeature-api");
```

#### Create Your Components

**src/components/MyFeaturePage.tsx:**

```typescript
import { useEffect, useState } from "react";
import { useApi } from "@checkstack/frontend-api";
import { myFeatureApiRef, type MyItem } from "../api";
import { Card, PageLayout } from "@checkstack/ui";

export const MyFeaturePage = () => {
  const api = useApi(myFeatureApiRef);
  const [items, setItems] = useState<MyItem[]>([]);

  useEffect(() => {
    api.getItems().then(setItems);
  }, [api]);

  return (
    <PageLayout title="My features">
      <div className="grid gap-4">
        {items.map((item) => (
          <Card key={item.id} className="p-4">
            <h3>{item.name}</h3>
          </Card>
        ))}
      </div>
    </PageLayout>
  );
};
```

#### Register Routes

**src/index.tsx:**

```typescript
import { createFrontendPlugin } from "@checkstack/frontend-api";
import { myFeatureRoutes, pluginMetadata } from "@checkstack/myfeature-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,

  // Register routes using typed route definitions. `load` lazily imports the
  // page; the framework code-splits it behind Suspense + an error boundary.
  routes: [
    {
      route: myFeatureRoutes.routes.home,
      load: () =>
        import("./components/MyFeaturePage").then((m) => ({
          default: m.MyFeaturePage,
        })),
    },
  ],
});
```

### 4. Verify

```bash
# Type check
bun run typecheck

# Lint
bun run lint
```

That's it! Your frontend plugin is ready to use.

> **Note:** Make sure you have also created the corresponding `-common` and `-backend` packages. See [Common Plugin Guidelines](/checkstack/developer-guide/common/plugins/) and [Backend Plugin Development](/checkstack/developer-guide/backend/plugins/) for details.

## Plugin Configuration

### `createFrontendPlugin(config)`

Creates a frontend plugin with the specified configuration.

**Parameters:**

#### `metadata` (required)

Plugin metadata from the common package (contains pluginId).

```typescript
import { pluginMetadata } from "@checkstack/myplugin-common";

metadata: pluginMetadata
```

#### `routes` (optional)

Register pages and their routes using RouteDefinitions from the common package.
Provide exactly one of `load` (lazy, the default) or `element` (eager). `load`
is code-split by the framework and fetched on navigation:

```typescript
import { myRoutes } from "@checkstack/myplugin-common";

routes: [
  {
    route: myRoutes.routes.home,
    load: () =>
      import("./pages/ItemListPage").then((m) => ({ default: m.ItemListPage })),
    // Required: who may reach the page, see its sidebar entry and find it in
    // the palette. See "Access gating".
    gate: { anyRule: [access.itemRead] },
  },
]
```

Use `element: <Page />` instead of `load` only for a page that must paint
without a chunk fetch (e.g. a login page on the unauthenticated critical path).

#### `extensions` (optional)

Register UI to inject into extension slots. `extensions` accepts only values
built by the plugin's **extension scope** (or the `define*` helpers), never a
raw `{ id, slot, component }` object: the scope checks the component against
the slot's context, requires `metadata` exactly when the slot declares it, and
prefixes every id with your plugin id.

```typescript
import { extensionScope, UserMenuItemsSlot } from "@checkstack/frontend-api";
import { SystemSettingsSectionsSlot } from "@checkstack/catalog-common";
import { pluginMetadata } from "@checkstack/myplugin-common";

const ext = extensionScope(pluginMetadata);

extensions: [
  // id becomes "myplugin.user-menu.items"
  ext.slot(UserMenuItemsSlot, {
    id: "user-menu.items",
    component: MyUserMenuItems, // light, always rendered -> eager
  }),
  ext.slot(SystemSettingsSectionsSlot, {
    id: "system-settings",
    metadata: { order: 50, title: "My settings" },
    // heavy, page-scoped -> lazy
    load: () =>
      import("./components/MyEditor").then((m) => ({ default: m.MyEditor })),
  }),
]
```

Provide exactly one of:

- `component` - an eagerly-bundled component. Use for LIGHT, always-on
  contributions (top bar items, user-menu links, badges) where code-splitting
  would just add a load flash.
- `load` - a lazy loader (same shape as a route's `load`). Use for HEAVY or
  page-scoped contributions (dashboards, editors, chart panels); the framework
  code-splits it behind Suspense + a per-plugin error boundary.

Three more builders cover the common shapes:

```typescript
extensions: [
  // A headless component the shell mounts once (a synchronizer, a guard).
  ext.headless({ id: "shell.synchronizer", component: MySynchronizer }),

  // A dashboard section. The id is also the widget id saved in dashboard
  // layouts, so it must never change.
  ext.dashboardWidget({
    id: "dashboard.upcoming",
    priority: 20,
    title: "Upcoming work",
    description: "Scheduled work coming up",
    icon: CalendarClock,
    defaultSize: { w: 24, h: 6 },
    load: () =>
      import("./Upcoming").then((m) => ({ default: m.Upcoming })),
  }),

  // An extension that only carries metadata (system actions, automation
  // option resolvers, subject kinds): no component, nothing rendered.
  ext.metadata(AutomationOptionsResolverSlot, {
    id: "automation-options-resolvers",
    metadata: { buildResolvers: buildMyResolvers },
  }),
]
```

`ext.fullId("x")` returns the full id (`"myplugin.x"`). Passing an id that
already starts with `"myplugin."` throws, so the prefix is never typed twice.

> [!IMPORTANT]
> Extension ids can be persisted (dashboard widget ids in saved layouts, for
> example). Renaming one is a data migration, not a refactor. Outside the scope,
> `createSlotExtension`, `defineHeadless`, `defineDashboardWidget` and
> `defineMetadataExtension` build the same extensions from a full id; use them in
> `*-common` packages that export extension factories for other plugins.

#### `tour` (optional)

The plugin's chapters of the welcome tour. `createFrontendPlugin` turns it into
the extension the tips plugin reads, so there is no wrapper and no id to write
(see [Tour chapters](/checkstack/developer-guide/frontend/tour-chapters/)):

```typescript
tour: {
  contribution: myTourContribution, // defineTourContribution(...) from your *-common
  // Optional done detection per step, keyed "<chapterId>/<stepId>".
  stepDone: { "tips.first-steps/add-thing": useHasThing },
},
```

#### `mentions` (optional)

The routing half of the mention providers for the record types the plugin owns.
The registry installs them when the plugin registers, so no module-scope call is
needed (see [Mentions](/checkstack/developer-guide/frontend/mentions/)):

```typescript
mentions: [
  {
    type: THING_MENTION_TYPE,
    displayName: "Things",
    toRoute: ({ id }) => resolveRoute(thingRoutes.routes.detail, { thingId: id }),
  },
],
```

#### `apis` (optional)

API implementations the plugin provides to other plugins. Most plugins provide
none: components call the backend through `usePluginClient`. Leave `apis` out
rather than passing `[]`.

> [!IMPORTANT]
> A plugin module has no import-time side effects. Everything a plugin registers
> is a field of `createFrontendPlugin` (routes, `extensions`, `settings`,
> `mentions`, `tour`), so loading, reloading and unloading a plugin at runtime
> behaves the same as at startup. Where another plugin owns a registry (the
> notification subject kinds, the subscription sub-controls), it exposes a slot;
> contribute a metadata-only extension to it.

#### `foreignSignals` (optional)

Cross-plugin realtime invalidation. The frontend `SignalAutoInvalidator` already invalidates `[[pluginId]]` for **every** signal owned by your plugin - you do not register your own signals here. Use `foreignSignals` only when your plugin's queries embed data owned by **another** plugin and must refetch when that plugin's signals fire.

```typescript
import { SYSTEM_STATUS_CHANGED } from "@checkstack/healthcheck-common";

// dependency-frontend embeds system health status in its queries, so it
// must refetch when healthcheck.system.status_changed fires.
foreignSignals: [SYSTEM_STATUS_CHANGED],
```

Pass actual `Signal` objects, not strings. Same-plugin signals must NOT be listed.

See [Signals](/checkstack/developer-guide/backend/signals/) for the full signal architecture.

## Using Plugin APIs in Components

Components access plugin APIs using the `usePluginClient` hook with TanStack Query integration.

### Basic Usage

```typescript
import { usePluginClient } from "@checkstack/frontend-api";
import { MyPluginApi } from "@checkstack/myplugin-common";

export const ItemListPage = () => {
  const client = usePluginClient(MyPluginApi);

  // Queries - automatic caching, loading states, deduplication
  const { data: items, isLoading, error } = client.getItems.useQuery({});

  if (isLoading) return <div>Loading...</div>;
  if (error) return <div>Error: {error.message}</div>;

  return (
    <div>
      {items?.map((item) => (
        <div key={item.id}>{item.name}</div>
      ))}
    </div>
  );
};
```

### Mutations with Cache Invalidation

```typescript
export const CreateItemForm = () => {
  const client = usePluginClient(MyPluginApi);

  // A mutation already invalidates this plugin's queries on success, so the
  // list refetches without extra code; `toast` reports the outcome.
  const createMutation = client.createItem.useMutation({
    toast: { ok: "Item created", fail: "Failed to create item" },
  });

  const handleSubmit = (data: CreateItem) => {
    createMutation.mutate(data);
  };

  return (
    <form onSubmit={handleSubmit}>
      <Button disabled={createMutation.isPending}>
        {createMutation.isPending ? "Creating..." : "Create"}
      </Button>
    </form>
  );
};
```

### Benefits

1. **No Manual State Management**: TanStack Query handles loading, error, and data states
2. **Automatic Request Deduplication**: Multiple components using the same query share one request
3. **Built-in Caching**: Configurable stale time and cache duration
4. **Background Refetching**: Stale data is automatically refreshed
5. **Type Safety**: Full TypeScript inference from contract definitions
  );
};
```text

### Benefits of Contract-Based Clients

1. **No Manual URL Construction**: RPC procedures are called like functions
2. **Full Type Safety**: Input and output types inferred from contract
3. **Auto-completion**: IDE suggests available procedures and their parameters
4. **Compile-Time Errors**: Contract changes immediately break incompatible frontend code
5. **No Duplication**: Single source of truth for API definitions

## Core APIs

The core provides these APIs for use in components:

### `usePluginClient`

Access plugin APIs with TanStack Query integration for automatic caching, loading states, and request deduplication:

```typescript
import { usePluginClient } from "@checkstack/frontend-api";
import { MyPluginApi } from "@checkstack/myplugin-common";

const client = usePluginClient(MyPluginApi);

// Queries - automatic caching and loading states
const { data, isLoading } = client.getItems.useQuery({});

// Mutations - with cache invalidation
const mutation = client.createItem.useMutation({
  onSuccess: () => queryClient.invalidateQueries({ queryKey: ["items"] }),
});
```

> **Note:** `proc()` derives the kind from `ai.effect`: a `read` procedure is a query, a `mutate` or `destructive` one a mutation.

#### Imperative `.call`

Each procedure also exposes a typed `.call(input)` for one-shot
imperative calls outside React Query, for async callbacks that cannot
host a hook (for example a `DynamicForm` options resolver). Prefer
`.useQuery` / `.useMutation` for anything tied to render or UI lifecycle.

```typescript
const client = usePluginClient(MyPluginApi);

const resolver = async (formValues) => {
  const items = await client.getItems.call({ parentId: formValues.parentId });
  return items.map((item) => ({ value: item.id, label: item.name }));
};
```

#### Mutation Dependency Hazard

> [!CAUTION]
> **Never put mutation objects in dependency arrays.** `useMutation()` returns a new object on every render, which causes infinite re-renders if used in `useEffect`, `useMemo`, or `useCallback` dependencies.

```typescript
// ❌ BAD - causes infinite loop
const mutation = client.createItem.useMutation();
const callback = useMemo(() => {...}, [mutation]); // mutation changes every render!

// ✅ GOOD - mutation is stable when accessed inside the callback, not as a dependency
const mutation = client.createItem.useMutation();
const callback = useMemo(() => {
  return () => mutation.mutate(data);
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [/* other stable deps */]);
```

The ESLint rule `checkstack/no-mutation-in-deps` catches this pattern.

### `accessApiRef`

Check user access rules.

```typescript
const accessApi = useApi(accessApiRef);

const canManage = accessApi.useAccess(access.itemManage.id);

if (canManage.allowed) {
  // Show management UI
}
```

### `authApiRef`

Access authentication state.

```typescript
const authApi = useApi(authApiRef);

const session = authApi.useSession();

if (session.user) {
  // User is logged in
}
```

## Access Gating

### Route-Level Access

```typescript
import { access } from "@checkstack/myplugin-common";

routes: [
  {
    route: myRoutes.routes.config,
    load: () =>
      import("./pages/ItemConfigPage").then((m) => ({
        default: m.ItemConfigPage,
      })),
    gate: { anyRule: [access.itemManage] },
  },
]
```

Users without access will see an "Access denied" page.

### Component-Level Access

```typescript
import { useApi, accessApiRef } from "@checkstack/frontend-api";
import { access } from "@checkstack/myplugin-common";

export const ItemListPage = () => {
  const accessApi = useApi(accessApiRef);
  const canCreate = accessApi.useAccess(access.itemCreate.id);

  return (
    <div>
      <h1>Items</h1>
      {canCreate.allowed && (
        <Button onClick={handleCreate}>Create Item</Button>
      )}
    </div>
  );
};
```

### Access Loading State

```typescript
const accessState = accessApi.useAccess(access.itemManage.id);

if (accessState.loading) {
  return <LoadingSpinner />;
}

if (!accessState.allowed) {
  return <AccessDenied />;
}

return <ItemConfigPage />;
```

## UI Components

Use components from `@checkstack/ui` for consistent styling:

```typescript
import {
  Button,
  Card,
  Input,
  Label,
  Table,
  Dialog,
  Select,
  Checkbox,
} from "@checkstack/ui";

export const ItemForm = () => {
  return (
    <Card>
      <Label htmlFor="name">Name</Label>
      <Input id="name" placeholder="Enter name" />
      
      <Label htmlFor="description">Description</Label>
      <Input id="description" placeholder="Enter description" />
      
      <Button type="submit">Save</Button>
    </Card>
  );
};
```

## Translatable labels

Labels on your plugin's definitions (`ia.label`, settings descriptors, slot metadata titles, tour chapters) are `Text`, a plain string or a `MessageRef` from `defineMessages`. Render one with the `useText()` hook, which resolves to the English default in 1.0 and lets a translation provider plug in later:

```tsx
import type { Text } from "@checkstack/common";
import { useText } from "@checkstack/frontend-api";

function PanelHeading({ panel }: { panel: { label: Text } }) {
  const t = useText();
  return <h2>{t(panel.label)}</h2>;
}
```

Use `resolveText` from `@checkstack/common` in pure helpers. See [Information architecture](/checkstack/developer-guide/frontend/information-architecture/) for `defineMessages`.

## Extension Slots

### Available Slots

Every slot in the platform (id, owning package, context type and a usage
example) is listed in the generated [extension catalog](/checkstack/developer-guide/reference/extension-catalog/). Core slots are
available from `@checkstack/frontend-api`:

```typescript
import {
  DashboardSlot,
  UserMenuItemsSlot,
  ShellHeadlessSlot,
  TopBarActionsSlot,
} from "@checkstack/frontend-api";
```

### Injecting into Slots

Build the extension with your plugin's scope and pass the `SlotDefinition`:

```typescript
import { extensionScope, UserMenuItemsSlot } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/myplugin-common";

const ext = extensionScope(pluginMetadata);

extensions: [
  ext.slot(UserMenuItemsSlot, {
    id: "user-menu.items",
    // Orders the item within the menu; see the extension-points guide.
    metadata: { priority: 50 },
    component: MyUserMenuItems,
  }),
]
```

### Example: User Menu Items

```typescript
import { DropdownMenuItem } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { myFeatureRoutes } from "@checkstack/myfeature-common";
import { Link } from "react-router";

export const MyUserMenuItems = () => {
  return (
    <>
      <DropdownMenuItem asChild>
        <Link to={resolveRoute(myFeatureRoutes.routes.home)}>My features</Link>
      </DropdownMenuItem>
    </>
  );
};
```

## Routing

### Navigation

Never hard-code a path. Resolve it from the route definition in your common package, so a moved route moves every link with it (old paths redirect through the route's `legacy` list):

```typescript
import { Link, useNavigate } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { myFeatureRoutes } from "@checkstack/myfeature-common";

// Using Link
<Link to={resolveRoute(myFeatureRoutes.routes.detail, { id: item.id })}>
  View item
</Link>

// Using navigate
const navigate = useNavigate();
navigate(resolveRoute(myFeatureRoutes.routes.detail, { id: item.id }));
```

Each route in `createRoutes` declares where it sits in the app with `ia` (a sidebar node, a parent route, or an exemption). See [Information architecture](/checkstack/developer-guide/frontend/information-architecture/) and [Frontend routing](/checkstack/developer-guide/frontend/routing/).

### Route Parameters

```typescript
import { useParams } from "react-router";

export const ItemDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  
  // Use id to fetch item
};
```

### Query Parameters

```typescript
import { useSearchParams } from "react-router";

export const ItemListPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  
  const page = searchParams.get("page") || "1";
  const filter = searchParams.get("filter") || "";
  
  const handlePageChange = (newPage: number) => {
    setSearchParams({ page: newPage.toString(), filter });
  };
};
```

## State Management

### Local State

```typescript
import { useState } from "react";

export const ItemForm = () => {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  
  return (
    <form>
      <Input value={name} onChange={(e) => setName(e.target.value)} />
      <Input value={description} onChange={(e) => setDescription(e.target.value)} />
    </form>
  );
};
```

### Server State with RPC

```typescript
import { useEffect, useState } from "react";
import { useApi } from "@checkstack/frontend-api";
import { myPluginApiRef, type Item } from "../api";

export const ItemListPage = () => {
  const api = useApi(myPluginApiRef);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    api
      .getItems()
      .then(setItems)
      .catch(setError)
      .finally(() => setLoading(false));
  }, [api]);

  if (loading) return <LoadingSpinner />;
  if (error) return <ErrorMessage error={error} />;

  return <ItemList items={items} />;
};
```

### Server State with TanStack Query (Recommended)

The preferred approach is using `usePluginClient` with TanStack Query integration. This provides automatic caching, deduplication, loading states, and background refetching.

```typescript
import { usePluginClient } from "@checkstack/frontend-api";
import { MyPluginApi } from "@checkstack/myplugin-common";

export const ItemListPage = () => {
  const client = usePluginClient(MyPluginApi);

  // Queries - automatic loading/error states
  const { data: items, isLoading, error } = client.getItems.useQuery({});

  if (isLoading) return <LoadingSpinner />;
  if (error) return <ErrorMessage error={error} />;

  return <ItemList items={items ?? []} />;
};
```

#### useQuery for Data Fetching

```typescript
// Query with no parameters
const { data, isLoading } = client.getItems.useQuery();

// Query with parameters
const { data: item } = client.getItem.useQuery({ id: itemId });

// Query with options (disable until ready)
const { data } = client.getItems.useQuery({ filter }, {
  enabled: !!filter,
  staleTime: 60_000, // Cache for 1 minute
});
```

#### useMutation for Data Modifications

```typescript
export const ItemForm = () => {
  const client = usePluginClient(MyPluginApi);

  // Invalidates this plugin's queries itself; `toast` reports the outcome.
  const createMutation = client.createItem.useMutation({
    toast: { ok: "Item created", fail: "Failed to create item" },
  });

  const handleSubmit = (data: CreateItem) => {
    createMutation.mutate(data);
  };

  return (
    <form onSubmit={handleSubmit}>
      <Button disabled={createMutation.isPending}>
        {createMutation.isPending ? "Creating..." : "Create"}
      </Button>
    </form>
  );
};
```

> **Note:** `proc()` derives the kind from `ai.effect` (`read` is a query, `mutate` and `destructive` are mutations). Queries expose `.useQuery()`, mutations expose `.useMutation()`.

## Forms

### Basic Form

```typescript
import { useState } from "react";
import { Button, Input, Label } from "@checkstack/ui";

export const ItemForm = ({ onSubmit }: { onSubmit: (data: ItemData) => void }) => {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({ name, description });
  };

  return (
    <form onSubmit={handleSubmit}>
      <div>
        <Label htmlFor="name">Name</Label>
        <Input
          id="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </div>
      
      <div>
        <Label htmlFor="description">Description</Label>
        <Input
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      
      <Button type="submit">Save</Button>
    </form>
  );
};
```

### Form with Validation

```typescript
import { z } from "zod";

const itemSchema = z.object({
  name: z.string().min(1, "Name is required"),
  description: z.string().optional(),
});

export const ItemForm = () => {
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    const result = itemSchema.safeParse({ name, description });
    
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      result.error.errors.forEach((err) => {
        if (err.path[0]) {
          fieldErrors[err.path[0].toString()] = err.message;
        }
      });
      setErrors(fieldErrors);
      return;
    }
    
    onSubmit(result.data);
  };

  return (
    <form onSubmit={handleSubmit}>
      <div>
        <Label htmlFor="name">Name</Label>
        <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
        {errors.name && <span className="text-status-down-text">{errors.name}</span>}
      </div>
    </form>
  );
};
```

## Common Patterns

### List Page with RPC

```typescript
import { useApi } from "@checkstack/frontend-api";
import { myPluginApiRef, type Item } from "../api";

export const ItemListPage = () => {
  const api = useApi(myPluginApiRef);
  const [items, setItems] = useState<Item[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    api.getItems().then(setItems);
  }, [api]);

  const handleDelete = async (id: string) => {
    await api.deleteItem(id);
    setItems(items.filter(item => item.id !== id));
  };

  return (
    <PageLayout
      title="Items"
      actions={
        <Button onClick={() => navigate(resolveRoute(myPluginRoutes.routes.create))}>
          Create item
        </Button>
      }
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell>{item.name}</TableCell>
              <TableCell>{item.description}</TableCell>
              <TableCell>
                <Button
                  variant="secondary"
                  onClick={() =>
                    navigate(resolveRoute(myPluginRoutes.routes.detail, { id: item.id }))
                  }
                >
                  View
                </Button>
                <Button onClick={() => handleDelete(item.id)} variant="destructive">
                  Delete
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </PageLayout>
  );
};
```

`PageLayout` (from `@checkstack/ui`) renders the page title, actions and loading and access states inside the app shell; the breadcrumbs come from the route's `ia` placement, so the page does not draw its own heading chrome. Paths come from the route definitions in your common package (`myPluginRoutes`), never from string literals.

### Detail Page

```typescript
export const ItemDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const api = useApi(myPluginApiRef);
  const [item, setItem] = useState<Item | null>(null);

  useEffect(() => {
    if (id) {
      api.getItem(id).then(setItem);
    }
  }, [id, api]);

  if (!item) return <LoadingSpinner />;

  return (
    <PageLayout title={item.name}>
      <p>{item.description}</p>
    </PageLayout>
  );
};
```

### Create/Edit Page

```typescript
export const ItemEditPage = () => {
  const { id } = useParams<{ id: string }>();
  const api = useApi(myPluginApiRef);
  const navigate = useNavigate();
  const [item, setItem] = useState<Item | null>(null);

  useEffect(() => {
    if (id) {
      api.getItem(id).then(setItem);
    }
  }, [id, api]);

  const handleSubmit = async (data: CreateItem) => {
    if (id) {
      await api.updateItem({ id, data });
    } else {
      await api.createItem(data);
    }
    navigate(resolveRoute(myPluginRoutes.routes.home));
  };

  return (
    <PageLayout title={id ? "Edit item" : "Create item"}>
      <ItemForm initialData={item} onSubmit={handleSubmit} />
    </PageLayout>
  );
};
```

## Best Practices

### 1. Use TypeScript

Always type your components and APIs:

```typescript
interface ItemListProps {
  items: Item[];
  onItemClick: (id: string) => void;
}

export const ItemList: React.FC<ItemListProps> = ({ items, onItemClick }) => {
  // ...
};
```

### 2. Extract Reusable Components

```typescript
// components/ItemCard.tsx
export const ItemCard = ({ item }: { item: Item }) => {
  return (
    <Card>
      <h3>{item.name}</h3>
      <p>{item.description}</p>
    </Card>
  );
};
```

### 3. Handle Loading and Error States

```typescript
if (loading) return <LoadingSpinner />;
if (error) return <ErrorMessage error={error} />;
if (!data) return <EmptyState />;
```

### 4. Use Semantic HTML

```typescript
<main>
  <header>
    <h1>Items</h1>
  </header>
  <section>
    <ItemList items={items} />
  </section>
</main>
```

### 5. Accessibility

```typescript
<Button aria-label="Delete item">
  <TrashIcon />
</Button>

<Input
  id="name"
  aria-describedby="name-error"
  aria-invalid={!!errors.name}
/>
```

### 6. Leverage Contract Types

Import types from the common package instead of redefining them:

```typescript
// ✅ Good - Use contract types
import type { Item, CreateItem } from "@checkstack/myplugin-common";

// ❌ Bad - Duplicate type definitions
interface Item {
  id: string;
  name: string;
  // ...
}
```

## Testing

### Component Tests

```typescript
import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { ItemCard } from "./ItemCard";

describe("ItemCard", () => {
  test("renders item name", () => {
    const item = { id: "1", name: "Test Item" };
    render(<ItemCard item={item} />);
    expect(screen.getByText("Test Item")).toBeInTheDocument();
  });
});
```

### E2E Tests with Playwright

```typescript
import { test, expect } from "@playwright/test";

test("create item", async ({ page }) => {
  await page.goto("/items");
  await page.click("text=Create Item");
  await page.fill("#name", "New Item");
  await page.click("text=Save");
  await expect(page.locator("text=New Item")).toBeVisible();
});
```

## Troubleshooting

### API Not Found

Check that:
1. The Api definition is exported from the `-common` package
2. Contract's `pluginId` matches backend router registration name
3. Backend for this plugin is running

### Type Errors with Contract

If TypeScript complains about contract types:
1. Ensure you're importing from the `-common` package
2. Verify the `*Api` definition and contract are exported from `src/index.ts`
3. Clear TypeScript cache: `rm -rf tsconfig.tsbuildinfo`
4. Restart the TypeScript language server

### Routes Not Working

Check that:
1. Routes are registered in plugin `routes` array
2. Route definitions use `route:` with RouteDefinition from common
3. Element is a valid React component
4. Every route spec declares `ia` and mounts where it may: run `bun run check:ia`

### Access Errors

Check that:
1. Access rule ID matches backend access rule
2. User has required role/access
3. Access check is not in loading state

### 404 Errors from Backend

If RPC calls return 404:
1. Verify backend router is registered with correct plugin ID
2. Ensure frontend uses the correct Api definition that matches backend pluginId
3. Check backend plugin is loaded (check backend logs)

## Dynamic Plugin Loading

Frontend plugins can be loaded and unloaded at runtime without a page refresh. When a frontend plugin is installed or uninstalled on the backend, the platform broadcasts a signal to all connected frontends, triggering automatic UI updates.

### Architecture

```mermaid
sequenceDiagram
    participant Admin as Admin UI
    participant Backend as Backend
    participant Signal as Signal Service
    participant Frontend as Frontend
    participant Registry as Plugin Registry

    Admin->>Backend: Install plugin
    Backend->>Backend: Load plugin
    Backend->>Signal: Broadcast PLUGIN_INSTALLED
    Signal->>Frontend: WebSocket signal
    Frontend->>Frontend: loadSinglePlugin()
    Frontend->>Registry: register(plugin)
    Registry->>Frontend: Re-render UI
```

### How It Works

1. **Signal Emission**: The backend emits `PLUGIN_INSTALLED` or `PLUGIN_DEREGISTERED` signals only for frontend plugins (those ending with `-frontend`)

2. **Frontend Signal Subscription**: The `usePluginLifecycle` hook listens for these signals:
   ```typescript
   // Automatically handled in App.tsx via usePluginLifecycle()
   useSignal(PLUGIN_INSTALLED, ({ pluginId }) => {
     loadSinglePlugin(pluginId);  // Dynamically loads JS/CSS
   });

   useSignal(PLUGIN_DEREGISTERED, ({ pluginId }) => {
     unloadPlugin(pluginId);  // Removes from registry
   });
   ```

3. **Registry Updates**: When a plugin is loaded/unloaded, the `pluginRegistry` increments its version, triggering React re-renders to pick up new routes and extensions.

### Plugin Registry Reactivity

The `pluginRegistry` supports dynamic updates:

```typescript
// Subscribe to registry changes
pluginRegistry.subscribe(() => {
  console.log("Registry changed, re-render!");
});

// Check if a plugin is registered
if (pluginRegistry.hasPlugin("my-plugin-frontend")) {
  // Plugin is available
}

// Get current version (increments on every change)
const version = pluginRegistry.getVersion();
```

### Signals Used

| Signal | Payload | Description |
|--------|---------|-------------|
| `PLUGIN_INSTALLED` | `{ pluginId: string }` | Frontend plugin was installed |
| `PLUGIN_DEREGISTERED` | `{ pluginId: string }` | Frontend plugin was removed |

> **Note**: Only plugins ending with `-frontend` trigger signals. Backend-only plugins are not signaled to the frontend.

## Distributing your plugin

When your `-frontend` package is part of a multi-package plugin (most are
- they ship alongside a `-backend` and possibly a `-common`), it gets
packed into a bundle by the runtime distribution tooling. See
[Plugin Distribution & Packing](/checkstack/developer-guide/architecture/plugin-distribution/)
for how the primary package's `checkstack.bundle` field declares siblings,
how `bunx @checkstack/scripts@latest plugin-pack --bundle` produces a single
bundle tarball, and the npm / GitHub release / GitHub Enterprise /
tarball-upload distribution channels operators can install from.

For local development, add `@checkstack/dev-server` as a devDependency,
wire `"dev": "checkstack-dev"` into your `package.json` scripts, and
run `bun run dev` from your plugin's repo - see
[Developing Plugins in Isolation](/checkstack/developer-guide/getting-started/plugin-development/).

## Next Steps

- [Developing Plugins in Isolation](/checkstack/developer-guide/getting-started/plugin-development/) - Running Checkstack locally for plugin dev
- [Plugin Distribution & Packing](/checkstack/developer-guide/architecture/plugin-distribution/) - How to ship your plugin to operators
- [Backend Plugin Development](/checkstack/developer-guide/backend/plugins/)
- [Common Plugin Guidelines](/checkstack/developer-guide/common/plugins/)
- [Extension Points](/checkstack/developer-guide/frontend/extension-points/)
- UI Component Library

