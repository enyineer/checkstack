---
title: "Write your first plugin"
description: "Scaffold a Checkstack plugin outside the monorepo, run it, change it end to end, test it as different users, check it and publish it."
sidebar:
  order: 1
---

This tutorial takes you from an empty folder to a published plugin. You scaffold a plugin in your own repository, run it inside a real Checkstack, add a procedure and show its result in a page, pin who may see it, test it, and pack it for an instance. You need [Bun](https://bun.sh) and nothing else: no monorepo checkout, no Postgres, no Docker.

The tutorial is the narrative path. For every option and layout in detail, see [Developing plugins in isolation](/checkstack/developer-guide/getting-started/plugin-development/). To add a specific kind of contribution (a health check strategy, a notification channel, an automation action, a dashboard widget), see [How to contribute X](/checkstack/developer-guide/reference/how-to-contribute/).

## Scaffold the plugin

Run the scaffolder with a name and an npm scope. The examples use `widget` and `acme`, so the package is `@acme/widget`.

```bash
bunx create-checkstack-plugin@latest widget --scope acme --author "Ada Lovelace" --license MIT --yes
cd widget
bun install
```

The author and the license are yours: the install dialog shows them to the operator. Without the flags the author is your name in `git config` and the license is `UNLICENSED`, and both can change until you publish.

Pass `--no-scope` for an unscoped name, `--no-git` to skip `git init`, and `--packages` to get three packages (`widget-common`, `widget-backend`, `widget-frontend`) instead of one. Third-party plugins should stay with the default single package: one version, one tarball, one `package.json`. The scaffolder resolves the published `@checkstack/*` versions from the registry and writes them as caret ranges.

> [!TIP]
> Always write `@latest`. Bun caches `bunx` packages by name and version and can otherwise run a stale scaffolder.

## What you got

The scaffold is a small Bun workspace with ONE plugin package in `packages/widget`. The package exposes three entry points through its `exports` map: `./common`, `./backend` and `./frontend`.

```text
widget/
  package.json              # workspace root: dev, generate, pack, doctor, compat, typecheck, lint, test
  tsconfig.json
  eslint.config.mjs
  .changeset/               # changesets config
  .github/workflows/ci.yml  # doctor, compat, typecheck, lint, test
  packages/widget/
    package.json            # checkstack.type "plugin", engines, exports, scripts
    vite.config.ts          # builds src/frontend as a Module Federation remote
    playwright.config.ts
    e2e/personas.e2e.ts     # the persona end-to-end test
    drizzle/                # migrations (append-only)
    src/
      common/               # the part both sides import
      backend/              # the server part
      frontend/             # the browser part
```

| File | What it is for |
| --- | --- |
| `src/common/plugin-metadata.ts` | `definePluginMetadata({ pluginId, title })`. The plugin id lives here, once. |
| `src/common/access.ts` | `defineResource(...)`: the access rules and the resource type team grants are keyed on. |
| `src/common/capabilities.ts` | What a role can be given: "View" and "Manage", each covering access rules. |
| `src/common/schemas.ts` | Zod schemas for the item and its create and update inputs, and the form built from them. |
| `src/common/rpc-contract.ts` | The oRPC contract. Each procedure declares who may call it (`access`, `instanceAccess`) and how people and AI agents find it (`docs`, `ai`). |
| `src/common/routes.ts` | `createRoutes(...)`: every page and where it sits in the app (`ia`). |
| `src/backend/index.ts` | `createBackendPlugin`: registers the resource and the router. |
| `src/backend/router.ts` | Implements the contract with `implementContract`. |
| `src/backend/service.ts`, `schema.ts` | Business logic and the Drizzle table. |
| `src/frontend/index.tsx` | `createFrontendPlugin`: routes, each with a lazy page and a `gate`. |
| `src/frontend/components/WidgetListPage.tsx` | The list page, using the typed client. |
| `src/frontend/components/CreateWidgetItemDialog.tsx` | The "New item" dialog, drawn from the schema. |
| `src/frontend/bunfig.toml` | Gives the frontend tests a DOM. |
| `src/frontend/route-audiences.ts` | Who may open each page, by persona. One object shared by the unit test and the e2e test. |

The three parts are layered. `common` imports neither of the others, and `frontend` and `backend` never import each other; `bun run doctor` checks this. Everything they share goes through `common`.

## Run it

```bash
bun run dev
```

The root script runs `checkstack-dev` in the plugin package. It starts the whole platform with your plugin next to it, and prints `Ready` with the address when you can open it.

- The app is on `http://localhost:5173`, the backend on `http://localhost:3000`.
- With no `DATABASE_URL` or `--db-url`, the dev server starts an embedded Postgres 16 and keeps its data in `./.checkstack/dev-db`. Delete that folder to start fresh.
- It creates a development encryption key in `./.checkstack/dev-key` on the first start. Set `ENCRYPTION_MASTER_KEY` to use your own.
- You are the `admin` persona by default. Restart with `--as editor`, `--as viewer` or `--as guest` (from `packages/widget`, `bun run dev -- --as viewer`) to see the plugin as a user with fewer rights. A small **Dev** tab at the top edge of the app switches the persona without a restart.

Open `http://localhost:5173`. The scaffold's page, **Widget**, is under **Explore** in the sidebar. Choose **New item** and create one: it goes through your contract, your router and your table.

Edits to files under `src/` update the page or restart the backend as you save. If a file does not compile, the terminal and the page show the file and the line, and the next save that compiles brings everything back.

The personas are real seeded users, authorized by the same code as in production, so a procedure that works for the `editor` persona works for a team-scoped user on a real instance. See [Developing plugins in isolation](/checkstack/developer-guide/getting-started/plugin-development/#test-as-another-user-personas) for what each persona holds.

## Change something end to end

You add a `countItems` procedure to the contract, implement it in the backend, and show the count on the page. Along the way you replace a hard-coded label with a translatable one.

### 1. Name your labels with defineMessages

Every user-facing label on a definition (a route, a settings page, an action, a strategy) is a `Text`: a plain string or a message reference. Declare references once in `common`, scoped to your plugin:

```ts
// src/common/messages.ts
import { defineMessages } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

export const widgetMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    widgets: "Widgets",
    total: "Total items",
  },
});
```

The keys become `widget.widgets` and `widget.total`. In 1.0 the English text is what shows; translations can be added later without changing your code. Export the object from `src/common/index.ts`:

```ts
export { widgetMessages } from "./messages";
```

Use it as the route's label. Placement in the information architecture (`ia`) is declared once on the route, and the sidebar, breadcrumbs and command palette all derive from it:

```ts
// src/common/routes.ts
import { createRoutes, IaNodes } from "@checkstack/common";

import { widgetMessages } from "./messages";

export const widgetRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    home: {
      path: "/",
      ia: {
        parent: IaNodes.explore,
        label: widgetMessages.widgets,
        icon: "Boxes",
      },
    },
  },
});
```

The route mounts at `/widget`. A listed page needs a Lucide `icon` name and a `parent` node from `IaNodes`; a detail or edit page uses `parentRoute` instead. See [Information architecture](/checkstack/developer-guide/frontend/information-architecture/) and [Frontend routing](/checkstack/developer-guide/frontend/routing/).

### 2. Add the procedure to the contract

In `src/common/rpc-contract.ts`, add a read procedure next to the others:

```ts
countItems: proc({
  userType: "user",
  access: [widgetAccess.read],
  instanceAccess: { by: "global" },
  docs: { summary: "Count the widget items." },
  ai: {
    label: "Count widget items",
    effect: "read",
    description: "Count how many widget items exist.",
  },
})
  .input(z.object({}))
  .output(z.object({ total: z.number().int().min(0) })),
```

The compiler forces every part of this block:

- `access` names the rules a caller needs. They come from the `defineResource` call in `access.ts`, which derives the rule ids `widget.item.read` and `widget.item.manage` and the resource type team grants are keyed on.
- `instanceAccess` says how the procedure is scoped. `{ by: "global" }` means the global rule alone decides. To let a team manage specific items instead, use `{ by: "id", idParam: "id" }` and friends; see [Frontend access gating](/checkstack/developer-guide/frontend/access-gating/) and [Teams](/checkstack/developer-guide/backend/teams/).
- `docs` feeds the API reference and `ai` makes the procedure discoverable to the built-in assistant and external MCP clients. `effect` is `read`, `mutate` or `destructive`. A `mutate` or `destructive` effect also generates the confirm card agents show to the user. Descriptions should use the words a person would search for.

If the procedure needed a new column you would also edit `src/backend/schema.ts` and run `bun run generate` to add the next migration. Never edit an existing migration; see [Change a schema after its first migration](/checkstack/developer-guide/backend/drizzle-schema/#change-a-schema-after-its-first-migration).

### 3. Implement it in the backend

Add the query to the service:

```ts
// src/backend/service.ts
import { count, desc, eq } from "drizzle-orm";

export class WidgetService {
  constructor(private readonly database: SafeDatabase<typeof schema>) {}

  // ... the other methods stay as they are

  async countItems() {
    const [row] = await this.database
      .select({ total: count() })
      .from(widgetItems);
    return { total: row?.total ?? 0 };
  }
}
```

Then the handler in `src/backend/router.ts`. The router is typed as `ContractRouter<typeof widgetContract>`, so a missing or mistyped handler is a compile error, and `implementContract` applies authentication and the access rules from the contract for you:

```ts
countItems: os.countItems.handler(async () => {
  return await service.countItems();
}),
```

Nothing else registers it: `rpc.registerRouter({ router, contract: widgetContract })` in `src/backend/index.ts` already covers every procedure of the contract.

### 4. Show it in the page

In `src/frontend/components/WidgetListPage.tsx`, call the typed client and resolve the label with `useText()`:

```tsx
import { usePluginClient, useText } from "@checkstack/frontend-api";
import { WidgetApi, widgetMessages } from "../../common";

export const WidgetListPage = () => {
  const client = usePluginClient(WidgetApi);
  const t = useText();
  // A gated read: `data` exists only once `state === "ready"`.
  const count = client.countItems.useGatedQuery({});
  // ...
  return (
    <PageLayout title={t(widgetMessages.widgets)} createAction={createButton}>
      {count.state === "ready" && (
        <p className="text-sm text-muted-foreground">
          {t(widgetMessages.total)}: {count.data.total}
        </p>
      )}
      {/* the table of items and the dialog, as before */}
    </PageLayout>
  );
};
```

The page's mutations (`client.deleteItem.useGatedMutation({ toast: { ok, fail } })`) already invalidate this plugin's queries and report the outcome, so the count refreshes after a delete without a manual refetch.

### 5. Decide who sees the page

The route in `src/frontend/index.tsx` carries one `gate`. The same gate guards the route and shows its sidebar entry:

```tsx
{
  route: widgetRoutes.routes.home,
  load: () =>
    import("./components/WidgetListPage").then((m) => ({
      default: m.WidgetListPage,
    })),
  gate: { anyRule: [widgetAccess.read] },
},
```

`{ anyRule: [...] }` is right while the resource is not team-scoped. Once you switch the contract to team-scoped `instanceAccess` modes, name the procedure the page calls instead, `gate: { procedure: WidgetApi.contract.listItems }`, so a user with a team grant and no global rule gets in too. The gate options are `{ procedure }`, `{ anyRule }`, `{ signedIn }`, `{ managesAnyTeam }`, `{ inAnyTeam }`, `{ public }`, `{ all }` and `{ any }`.

The page title is now "Widgets", so update the heading the persona e2e test looks for in `e2e/personas.e2e.ts`. The scaffold's page tests mock `listItems` only: add `countItems: async () => ({ total: 0 })` to their `mockApi(WidgetApi, { ... })` blocks, because a procedure you do not mock fails the test and names itself.

```ts
import type { Page } from "@playwright/test";

const heading = (page: Page) =>
  page.getByRole("heading", { name: "Widgets" });
```

## Test it

The scaffold ships tests for all three parts and `bun run test` runs them. Each tool answers a different question, so use the cheapest one that can fail for the bug you fear.

**The backend, as a chosen user.** `createTestPlugin` runs your real `register()` and `init()` against fake core services. `callRouterError` calls a procedure through the real middleware chain as a principal you choose:

```ts
// src/backend/index.test.ts
import { describe, it, expect } from "bun:test";
import {
  callRouterError,
  createTestPlugin,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import widgetBackend from "./index";
import type { createWidgetRouter } from "./router";

describe("widget backend", () => {
  it("refuses to count the items without the read rule", async () => {
    const t = createTestPlugin({ plugin: widgetBackend });
    await t.init();
    const router = t.routerAt<ReturnType<typeof createWidgetRouter>>();

    const error = await callRouterError({
      procedure: router.countItems,
      input: {},
      as: userPrincipal({ id: "nobody", rules: [] }),
    });

    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });
});
```

`callRouter` is the success-path counterpart, and the principal builders are `adminPrincipal`, `userPrincipal`, `teamPrincipal`, `servicePrincipal`, `applicationPrincipal` and `anonymousPrincipal`. See [Backend test utilities](/checkstack/developer-guide/testing/backend-utilities/).

**The page, as a persona.** `renderPlugin` mounts the route the way the app shell does and answers only the procedures you mock:

```tsx
// src/frontend/components/WidgetListPage.test.tsx
const view = await renderPlugin({
  plugin: widgetPlugin,
  route: widgetRoutes.routes.home,
  as: adminPersona(),
  apis: [
    mockApi(WidgetApi, {
      listItems: async () => [item],
      countItems: async () => ({ total: 1 }),
    }),
  ],
});

expect(await view.findByText("Total items: 1")).toBeTruthy();
```

**Who may open what.** `expectGateMatrix` evaluates every route gate for each persona without a browser. The expected audiences live in `src/frontend/route-audiences.ts`, so adding a route without deciding its audience fails the test:

```ts
// src/frontend/route-audiences.ts
export const routeAudiences = {
  [widgetRoutes.routes.home.id]: ["admin", "editor", "viewer"],
} as const satisfies GateMatrixExpectation;
```

**The real app, as a persona.** `e2e/personas.e2e.ts` uses Playwright against a running dev server and checks the same `routeAudiences` object end to end. Start `bun run dev` in one terminal, then in `packages/widget` run:

```bash
bunx playwright install chromium
bun run test:e2e
```

See [Frontend testing](/checkstack/developer-guide/testing/frontend-testing/) for the persona fixtures.

## Common mistakes

Each of these passes the type checker and shows up later. `bun run doctor` and the boot rules catch the first two for you.

- **Contributing from `register()`.** `env.getExtensionPoint(...)` throws there. Call it in `init` ([CSP201](/checkstack/developer-guide/reference/boot-rules/#csp201)).
- **Unbounded input.** Every string and array of an input or a config schema needs `.max()` ([CSP404](/checkstack/developer-guide/reference/boot-rules/#csp404)).
- **`instanceAccess: { by: "global" }` on something a team works with.** It checks global rules only, so a user whose access comes from a team is refused. Pick a mode from [Teams and resource-level access control](/checkstack/developer-guide/backend/teams/).
- **Editing a migration that has run.** The database remembers it. Change `schema.ts` and generate a new one ([Drizzle schema](/checkstack/developer-guide/backend/drizzle-schema/)).
- **Gating a team-scoped page on a rule.** Use `gate: { procedure }` with the procedure the page calls, or team users never see it ([Frontend access gating](/checkstack/developer-guide/frontend/access-gating/)).

## Check it

Run the same checks CI runs. They work offline against your installed dependencies.

```bash
bun run doctor
bun run compat
bun run typecheck
bun run lint
```

- `bun run doctor` audits the plugin: the manifest, who the plugin belongs to and `checkstack.engines`, layering between the three parts, `meta.ai` and `docs` on every procedure, bounded inputs, IA placement, gates and config schemas. A fresh scaffold passes with no findings. See [Plugin doctor](/checkstack/developer-guide/tooling/plugin-doctor/).
- `bun run compat` checks every `@checkstack/*` name you import against the exports snapshot each installed host package ships. Run it after upgrading `@checkstack/*` and in CI. See [Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/#compatibility-check-in-ci-compat).
- `typecheck` and `lint` are the usual `tsgo -b` and ESLint, including the Checkstack style rules for the frontend.

The scaffolded `.github/workflows/ci.yml` runs doctor, compat, typecheck, lint and test on every push and pull request, and weekly, so a new Checkstack release that breaks your plugin shows up even when you did not change it.

## Pack and publish

```bash
bun run pack
```

`pack` runs `doctor`, then `typecheck` and `lint`, builds the frontend as a Module Federation remote, and writes ONE tarball to `packages/widget/.checkstack/pack/` (for this plugin, `acme-widget-0.1.0.tgz`). Any doctor finding stops the pack. It also writes the plugin id from your `definePluginMetadata` into the packed `package.json`, so the id exists once, in code.

The `checkstack.engines` field in the plugin's `package.json` is the range of Checkstack releases the plugin supports, for example `"^1.0.0"`. The scaffold derives it from the host release at scaffold time. The platform refuses an incompatible plugin at install and again at boot, and `doctor` flags a range with no upper bound. See [Host compatibility](/checkstack/developer-guide/architecture/plugin-distribution/#host-compatibility-checkstackengines).

The scaffold starts at version 0.1.0, which is your first release. For each later one, record what changed and let the changeset raise the version:

```bash
bun run changeset
bun run changeset version
```

Publish the packed tarball to npm, or attach it to a release:

```bash
npm publish ./packages/widget/.checkstack/pack/acme-widget-0.1.0.tgz --access public
```

To install it into an instance, open **Settings > Platform > Plugins** in Checkstack and add the package from npm, or upload the `.tgz` directly. The platform validates the manifest, checks `checkstack.engines`, runs your migrations and loads the backend and the frontend remote. See [Install a plugin](/checkstack/user-guide/guides/install-a-plugin/) for the operator view and [Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/) for channels, integrity checks and the release workflow.

## Where to go next

- [How to contribute X](/checkstack/developer-guide/reference/how-to-contribute/) lists every extension point with its package and guide.
- [Boot rules and errors](/checkstack/developer-guide/reference/boot-rules/) explains every error code you may meet on the way.
- [Backend plugins](/checkstack/developer-guide/backend/plugins/) and [Frontend plugins](/checkstack/developer-guide/frontend/plugins/) cover registration in depth.
- [Plugin system](/checkstack/developer-guide/architecture/plugin-system/) and [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/) explain how plugins are loaded and why they are laid out this way.
- [Contributing](/checkstack/developer-guide/getting-started/contributing/) covers working inside the monorepo.
