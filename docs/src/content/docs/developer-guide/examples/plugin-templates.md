---
title: "Plugin templates"
description: "Starter snippets for a plugin's contract, router, access rules, routes and frontend, and what the generator adds around them."
---

These snippets are the smallest working version of each part of a plugin. [`create-checkstack-plugin`](/checkstack/developer-guide/getting-started/plugin-development/#bootstrap-a-new-plugin-repo) writes all of them for you.

## Contract

```ts
// widget-common/src/rpc-contract.ts
import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { widgetAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { CreateItemSchema, ItemSchema } from "./schemas";

export const widgetContract = {
  listItems: proc({
    userType: "user",
    access: [widgetAccess.read],
    instanceAccess: { by: "global" },
    docs: { summary: "List widget items, newest first." },
    ai: {
      label: "List widget items",
      effect: "read",
      description: "List widget items, newest first. Use limit and offset to page through them.",
    },
  })
    .input(
      z.object({
        limit: z.number().int().min(1).max(200).default(50).describe("Maximum number of items."),
        offset: z.number().int().min(0).default(0).describe("Number of items to skip."),
      }),
    )
    .output(z.array(ItemSchema)),

  createItem: proc({
    userType: "user",
    access: [widgetAccess.manage],
    instanceAccess: { by: "global" },
    docs: { summary: "Create a widget item." },
    ai: {
      label: "Create widget item",
      effect: "mutate",
      description: "Create a widget item with a name.",
    },
  })
    .input(CreateItemSchema)
    .output(ItemSchema),
};

export const WidgetApi = createClientDefinition({ plugin: pluginMetadata, contract: widgetContract });
```

`instanceAccess: { by: "global" }` means that only the access rule decides. To let teams manage single items, see [Teams](/checkstack/developer-guide/backend/teams/).

## Router

`implementContract` checks the access rules of the contract before a handler runs:

```ts
// widget-backend/src/router.ts
import { implementContract, type SafeDatabase } from "@checkstack/backend-api";
import { widgetContract } from "@acme/widget-common";
import { desc } from "drizzle-orm";
import * as schema from "./schema";

const os = implementContract(widgetContract);

export function createWidgetRouter({
  database,
}: {
  database: SafeDatabase<typeof schema>;
}) {
  return os.router({
    listItems: os.listItems.handler(async ({ input }) =>
      database
        .select()
        .from(schema.items)
        .orderBy(desc(schema.items.createdAt))
        .limit(input.limit)
        .offset(input.offset),
    ),

    createItem: os.createItem.handler(async ({ input }) => {
      const [item] = await database.insert(schema.items).values(input).returning();
      return item;
    }),
  });
}
```

## Access rules

```ts
// widget-common/src/access.ts
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * The team-scopable resource, declared once. Rule ids, the resource type and
 * (in the backend) the resolver and default capabilities derive from it.
 */
export const widgetResource = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View items" },
    manage: { description: "Create, update, delete items" },
  },
});

export const widgetAccess = widgetResource.rules;
export const widgetResourceTypes = { widget: widgetResource.type };

// Backend: env.registerResource({ resource: widgetResource });
```

## Routes

```ts
// widget-common/src/routes.ts
import { createRoutes, IaNodes } from "@checkstack/common";

export const widgetRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    home: {
      path: "/",
      ia: { parent: IaNodes.explore, label: "Widgets", icon: "Boxes" },
    },
  },
});
```

## Frontend plugin

```tsx
// widget-frontend/src/index.tsx
import { createFrontendPlugin } from "@checkstack/frontend-api";
import { pluginMetadata, widgetAccess, widgetRoutes } from "@acme/widget-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: widgetRoutes.routes.home,
      load: () => import("./components/ItemsPage").then((m) => ({ default: m.ItemsPage })),
      gate: { anyRule: [widgetAccess.read] },
    },
  ],
});
```

A page calls the backend with `usePluginClient(WidgetApi)`; there is no API to register.

## Generated lint config

`create-checkstack-plugin` writes a root `eslint.config.mjs` into the standalone
workspace. Besides the TypeScript and React hooks rules, it registers the
published `@checkstack/eslint-plugin` and applies its `recommended` preset to the
frontend package only (the rules check Tailwind class tokens, which backend and
common code do not have):

```js
// eslint.config.mjs (generated)
import checkstack from "@checkstack/eslint-plugin";

export default tseslint.config(
  // ...ignores, js and typescript-eslint presets...
  {
    ...checkstack.configs.recommended,
    files: ["packages/*-frontend/**/*.{ts,tsx}"],
  },
);
```

The root `package.json` lists `@checkstack/eslint-plugin` as a dev dependency. The
preset turns `checkstack/porcelain-visual-rules` on as an error (gradients,
shadows, blur, raw palette colors, `rounded-full` outside avatars, status
stripes, unguarded infinite animations); each message names the token to use
instead.


## Backend contract package

`bun run create widget --with-backend-api` (or `create-checkstack-plugin widget --with-backend-api`, which implies `--packages`) adds `widget-backend-api` next to the trio. It declares `"checkstack": { "type": "backend-api" }` and depends only on `@checkstack/backend-api`, `@checkstack/common`, `widget-common` and `zod`. The template exports one extension point, a contributor interface and a hook:

```ts
export interface WidgetContributor {
  id: string;
  describe(args: { itemId: string }): Promise<string>;
}
export const widgetExtensionPoint =
  createExtensionPoint<WidgetExtensionPoint>({ plugin: pluginMetadata, id: "contributor" });
export const widgetHooks = {
  itemCreated: defineHook({ plugin: pluginMetadata, id: "item.created", payload: z.object({ itemId: z.string() }) }),
} as const;
```

When the contract package is generated, the generated backend depends on it, lists it in `checkstack.bundle` and registers the extension point from it. Other plugins' backends import `widget-backend-api`, never `widget-backend`.

## Single-package layout

`create-checkstack-plugin` (and `bun run create --single`) renders the same
common, backend and frontend templates into ONE package, under
`src/common`, `src/backend` and `src/frontend`. Only the imports between the
parts differ: the backend and the frontend import the contract with a relative
path instead of a package name.

```ts
// src/backend/router.ts (single package)
import { widgetContract } from "../common";
```

```ts
// src/backend/router.ts (three packages)
import { widgetContract } from "@acme/widget-common";
```

## Next steps

- [Backend Plugin Guide](/checkstack/developer-guide/backend/plugins/)
- [Frontend Plugin Guide](/checkstack/developer-guide/frontend/plugins/)
- [Common Plugin Guide](/checkstack/developer-guide/common/plugins/)
- [Scaffold a plugin with `create-checkstack-plugin`](/checkstack/developer-guide/getting-started/plugin-development/#bootstrap-a-new-plugin-repo)
- [Drizzle Schema Isolation](/checkstack/developer-guide/backend/drizzle-schema/)
