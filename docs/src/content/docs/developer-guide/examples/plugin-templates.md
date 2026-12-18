---
title: "Plugin Templates"
description: "Starter snippets for plugin routers, contract bindings, and oRPC handlers."
---
## Minimal Contract-Based Router

```typescript
// plugins/my-feature-backend/src/router.ts
import { implementContract } from "@checkstack/backend-api";
import { myFeatureContract } from "@checkstack/my-feature-common";

const os = implementContract(myFeatureContract);

export function createMyFeatureRouter({ database }) {
  return os.router({
    getItems: os.getItems.handler(async () => {
      return await database.select().from(schema.items);
    }),
    
    createItem: os.createItem.handler(async ({ input }) => {
      const [item] = await database.insert(schema.items).values(input).returning();
      return item;
    }),
  });
}
```

---

## Minimal oRPC Contract

```typescript
// plugins/my-feature-common/src/rpc-contract.ts
import { oc } from "@orpc/contract";
import type { ProcedureMetadata } from "@checkstack/common";
import { z } from "zod";
import { myFeatureAccess } from "./access";

const _base = oc.$meta<ProcedureMetadata>({});

export const myFeatureContract = {
  getItems: _base
    .meta({ userType: "user", access: [myFeatureAccess.myfeatureRead] })
    .output(z.array(ItemSchema)),

  createItem: _base
    .meta({ userType: "user", access: [myFeatureAccess.myfeatureManage] })
    .input(CreateItemSchema)
    .output(ItemSchema),
};
```

---

## Minimal Access Rules

```typescript
// plugins/my-feature-common/src/access.ts
import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * The team-scopable resource, declared once. Rule ids, the resource type and
 * (in the backend) the resolver and default capabilities derive from it.
 */
export const myFeatureResource = defineResource(pluginMetadata, "myfeature", {
  label: "My feature",
  levels: {
    read: { description: "View items" },
    manage: { description: "Create, update, delete items" },
  },
});

export const myFeatureAccess = myFeatureResource.rules;
export const myFeatureResourceTypes = { myfeature: myFeatureResource.type };

// Backend: env.registerResource({ resource: myFeatureResource });
```

---

## Minimal Routes

```typescript
// plugins/my-feature-common/src/routes.ts
import { createRoutes, IaNodes } from "@checkstack/common";

export const myFeatureRoutes = createRoutes("my-feature", {
  home: {
    path: "/",
    ia: { parent: IaNodes.explore, label: "Items" },
  },
});
```

---

## Minimal Frontend Plugin

```typescript
// plugins/my-feature-frontend/src/index.tsx
import { createFrontendPlugin, rpcApiRef, type ApiRef } from "@checkstack/frontend-api";
import { myFeatureApiRef, type MyFeatureApiClient } from "./api";
import { myFeatureRoutes, MyFeatureApi, pluginMetadata, myFeatureAccess } from "@checkstack/my-feature-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,

  routes: [
    {
      route: myFeatureRoutes.routes.home,
      load: () => import("./components/ItemsPage").then((m) => ({ default: m.ItemsPage })),
      gate: { anyRule: [myFeatureAccess.myfeatureRead] },
    },
  ],

  apis: [
    {
      ref: myFeatureApiRef,
      factory: (deps: { get: <T>(ref: ApiRef<T>) => T }): MyFeatureApiClient => {
        const rpcApi = deps.get(rpcApiRef);
        return rpcApi.forPlugin(MyFeatureApi);
      },
    },
  ],
});
```

---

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
shadows, blur, raw palette colours, `rounded-full` outside avatars, status
stripes, unguarded infinite animations); each message names the token to use
instead.

---

## Backend contract package

`bun run create widget --with-backend-api` (or `create-checkstack-plugin widget --with-backend-api`, which implies `--packages`) adds `widget-backend-api` next to the trio. It declares `"checkstack": { "type": "backend-api" }` and depends only on `@checkstack/backend-api`, `@checkstack/common`, `widget-common` and `zod`. The template exports one extension point, a contributor interface and a hook:

```ts
export interface WidgetContributor {
  sourceId: string;
  describe(args: { itemId: string }): Promise<string>;
}
export const widgetExtensionPoint =
  createExtensionPoint<WidgetExtensionPoint>({ id: "widget.contributors" });
export const widgetHooks = {
  itemCreated: defineHook({ id: "widget.item.created", payload: z.object({ itemId: z.string() }) }),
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

// src/backend/router.ts (three packages)
import { widgetContract } from "@acme/widget-common";
```

## See Also

- [Backend Plugin Guide](/checkstack/developer-guide/backend/plugins/)
- [Frontend Plugin Guide](/checkstack/developer-guide/frontend/plugins/)
- [Common Plugin Guide](/checkstack/developer-guide/common/plugins/)
- [Scaffold a plugin with `create-checkstack-plugin`](/checkstack/developer-guide/getting-started/plugin-development/#bootstrap-a-new-plugin-repo)
- [Drizzle Schema Isolation](/checkstack/developer-guide/backend/drizzle-schema/)
