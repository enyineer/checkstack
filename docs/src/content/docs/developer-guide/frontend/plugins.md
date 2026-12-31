---
title: "Frontend plugin development"
description: "Write a frontend plugin: createFrontendPlugin, gated routes with IA placement, settings pages, slot extensions, the RPC client hooks, federation and tests."
---

A frontend plugin contributes pages, settings, and UI that other plugins' slots render. Everything it registers is a field of one `createFrontendPlugin` call, and every page is placed in the fixed information architecture and guarded by one serializable gate that comes from the same contract the backend enforces.

This page is the reference for that API. To build a plugin from scaffold to published package, follow the [first plugin tutorial](/checkstack/developer-guide/getting-started/first-plugin/). To find the slot for a particular kind of UI contribution, use the [contribution index](/checkstack/developer-guide/reference/how-to-contribute/) and the generated [extension catalog](/checkstack/developer-guide/reference/extension-catalog/).

## Scaffold a plugin

```bash
# A whole plugin (common + backend + frontend) in plugins/, no prompts
bun run create myfeature --kind full --location plugins --yes

# Only the frontend package
bun run create myfeature --kind frontend --location plugins --yes

bun install
```

The frontend package of a full plugin looks like this:

```text
plugins/myfeature-frontend/
├── package.json            # checkstack.type "frontend", federation build, scripts
├── vite.config.ts          # export default defineFederationRemote();
├── playwright.config.ts
├── e2e/personas.e2e.ts     # same route audiences, against a running dev server
└── src/
    ├── index.tsx           # createFrontendPlugin(...)
    ├── api.ts              # re-exports the Api definition and types from -common
    ├── route-audiences.ts  # who may open each page, per persona
    ├── gates.test.ts       # gate matrix test, no browser
    ├── preview.tsx         # dev-server preview entry
    └── components/
        ├── MyfeatureListPage.tsx
        └── MyfeatureListPage.test.tsx
```

The scaffold passes `bun run typecheck`, `bun run lint`, `bun run test` and `doctor` as generated. Keep it that way as you change it. See [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/) for the single-package form, where the frontend lives in `src/frontend/index.tsx`.

## The plugin file

```tsx
import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  MyfeatureApi,
  myfeatureRoutes,
  pluginMetadata,
} from "@acme/myfeature-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: myfeatureRoutes.routes.home,
      load: () =>
        import("./components/MyfeatureListPage").then((m) => ({
          default: m.MyfeatureListPage,
        })),
      // ONE gate guards the route AND shows its sidebar entry.
      gate: { procedure: MyfeatureApi.contract.listItems },
    },
  ],
});

export * from "./api";
```

`metadata` comes from the `-common` package, so the plugin id lives in one place. The module exposes the plugin as its `default` export (or, without a default, as its one and only named plugin export; several named plugin exports and no default is a load error, because "the first one" would depend on export order). The module has no import-time side effects: everything the plugin registers is a field of `createFrontendPlugin`, so loading, reloading and unloading at runtime behave like startup.

| Field | Purpose |
|-------|---------|
| `routes` | Pages. Each has a `route` (from `-common`), a required `gate`, and exactly one of `load` (lazy, the default) or `element` (eager). |
| `extensions` | UI injected into slots, built with an extension scope. |
| `settings` | Settings pages and sections (`pages`, `sections`). |
| `redirects` | Function redirects for old URLs whose target depends on the query. |
| `mentions` | The routing half of mention providers for record types you own. |
| `displayNames` | Names for the ids of definitions you own, so pages never show a raw id. See [Display names](/checkstack/developer-guide/frontend/display-names/). |
| `apis` | API implementations offered to other plugins, each built with `defineApi({ ref, factory })`, which checks that the factory returns the type of the ref. Most plugins offer none; omit it. Factories are resolved lazily and memoized (`createApiResolver`), so `deps.get(otherRef)` works whichever plugin registered first and an unrelated plugin installing does not rebuild your API. The registry rejects a ref provided twice, a ref the host owns (`core.logger`, `core.fetch`, `core.rpc`) and, for a plugin installed at runtime, a ref not named `<pluginId>.<name>`. |

## Routes, placement and gates

### Declare the route in common

A route is declared once in `*-common/src/routes.ts` and carries its place in the information architecture as `ia`. The sidebar, breadcrumbs and active state derive from it.

```ts
import { createRoutes, IaNodes } from "@checkstack/common";

export const myfeatureRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    home: {
      path: "/",
      ia: {
        parent: IaNodes.monitors,
        label: "My feature",
        icon: "Boxes",
        keywords: ["items", "things"],
      },
    },
    detail: {
      path: "/:itemId",
      ia: { parentRoute: "home", label: "Item" },
    },
  },
});
```

`ia` is one of `{ parent, label, icon, order?, keywords?, listed? }` for a page users navigate to, `{ parentRoute, label }` for a detail, create or edit page, or `{ exempt, reason }` for anonymous pages and sign-in flows. A new plugin mounts at `/<pluginId>`. The flat nouns in `RESERVED_MOUNT_NOUNS` (`/systems`, `/settings`, ...) belong to the platform: only plugins bundled with Checkstack may mount there, and the plugin registry rejects a plugin installed at runtime whose routes sit under one. Labels are sentence case. Never hard-code a path: use `resolveRoute(myfeatureRoutes.routes.detail, { itemId })`. See [Information architecture](/checkstack/developer-guide/frontend/information-architecture/) and [Routing](/checkstack/developer-guide/frontend/routing/) for the rules, `legacy` paths and the checks (`bun run check:ia`).

### Gate every route

`gate` is required and is a serializable `Gate` from `@checkstack/common`. The same gate guards the route, shows its sidebar entry, and decides its settings and command palette visibility, so they cannot disagree.

| Gate | Use for |
|------|---------|
| `{ procedure: Api.contract.x }` | A management or team-scopable page. Derives the access rule and the team capability from the procedure's `access` and `instanceAccess`, so a team-scoped user with no global rule is let in. |
| `{ anyRule: [rule] }` | A plain global rule, only when the resource is not team-scoped. |
| `{ signedIn: true }` | Any signed-in user. |
| `{ managesAnyTeam: true }`, `{ inAnyTeam: true }` | Team-based surfaces. |
| `{ public: true }` | Anonymous pages. |
| `{ all: [...] }`, `{ any: [...] }` | Combinations. There is no negation. |

Gate a management page on the procedure that writes (`createItem`), not on a read rule. `bun run check:manage-capabilities` fails when a gate on a manage rule of a team-scopable type does not cover that type's team capability. See [Frontend access gating](/checkstack/developer-guide/frontend/access-gating/).

Optional route fields: `chrome` (`"app"`, `"minimal"` or `"none"`), `scope` (which global scope controls the top bar shows; `{ time: true }` for pages that read data over time), `kiosk` (the page supports wall mode), and `recent` (`true`, or `{ resourceType, idParam }`, to opt the page into the Starred and Recent band).

## Settings pages

Configuration lives on a settings page, one per descriptor, in one of three audience sections: personal (you), organization (managers) or platform (admins). A settings page is declared once in `*-common` with `defineSettingsPage`, which synthesizes its routes, and the frontend supplies the components:

```ts
// myfeature-common/src/settings.ts
import { defineSettingsPage, settingsRouteMap } from "@checkstack/common";
import { myfeatureContract } from "./rpc-contract";
import { pluginMetadata } from "./plugin-metadata";

export const myfeatureSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "myfeature",
  group: "organization",
  label: "My feature",
  description: "Configure how items behave.",
  icon: "SlidersHorizontal",
  keywords: ["items", "defaults"],
  sections: [
    {
      id: "defaults",
      label: "Defaults",
      // Name the procedure that WRITES, never a read rule.
      gate: { procedure: myfeatureContract.setMyfeatureSettings },
      aiTools: ["myfeature.getMyfeatureSettings", "myfeature.setMyfeatureSettings"],
    },
  ],
});

// routes.ts: the pages of the plugin plus those of its settings page
export const myfeatureRoutes = mergeRoutes(
  createRoutes({ plugin: pluginMetadata, routes: { home, detail } }),
  settingsRouteMap(myfeatureSettingsPage),
);
```

```tsx
// myfeature-frontend/src/index.tsx
export default createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: myfeatureSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/MyfeatureSettingsPage").then((m) => ({
            default: m.MyfeatureSettingsPage,
          })),
      },
    ],
  },
});
```

A page can also take `sectionLoads` and `subRouteLoads` keyed by section or sub-route, and a `scope`. Combine settings routes with other routes of the plugin using `mergeRoutes`. Route ids are persisted, so a page that already shipped keeps its keys through `routes`, `section.route` and `subRoutes[].key`. Settings show only what the caller can change: a section gate must name the writing procedure or a team capability. A page every signed-in user can open belongs in the personal group. See [Settings pages](/checkstack/developer-guide/frontend/settings/).

## Extensions and slots

`extensions` accepts only values built by the plugin's extension scope (or the `define*` helpers), never a raw object. The scope checks the component against the slot's context, requires `metadata` exactly when the slot declares it, and prefixes every id with your plugin id.

```tsx
import { extensionScope, UserMenuItemsSlot } from "@checkstack/frontend-api";
import { SystemSettingsSectionsSlot } from "@checkstack/catalog-common";
import { pluginMetadata } from "@acme/myfeature-common";

const ext = extensionScope({ plugin: pluginMetadata });

extensions: [
  // id becomes "myfeature.user-menu.items"
  ext.slot(UserMenuItemsSlot, {
    id: "user-menu.items",
    metadata: { order: 50 },
    component: MyUserMenuItems, // light, always rendered: eager
  }),
  ext.slot(SystemSettingsSectionsSlot, {
    id: "system-settings",
    metadata: { order: 50, title: "My feature" },
    // heavy, page-scoped: lazy
    load: () => import("./components/MyEditor").then((m) => ({ default: m.MyEditor })),
  }),
],
```

Provide exactly one of `component` (eager; for light, always-on contributions such as top bar items and badges) or `load` (a lazy loader behind Suspense and a per-plugin error boundary; for heavy or page-scoped UI). Three more builders cover the common shapes:

```tsx
extensions: [
  // A headless component the shell mounts once (a synchronizer, a guard).
  ext.headless({ id: "shell.synchronizer", component: MySynchronizer }),

  // A dashboard widget. The id is also the widget id saved in dashboard
  // layouts, so it must never change.
  ext.dashboardWidget({
    id: "dashboard.upcoming",
    order: 20,
    title: "Upcoming work",
    description: "Scheduled work coming up",
    icon: CalendarClock,
    defaultSize: { w: 24, h: 6 },
    load: () => import("./Upcoming").then((m) => ({ default: m.Upcoming })),
  }),

  // An extension that only carries metadata: nothing is rendered.
  ext.metadata(OptionsResolverSlot, {
    id: "options.metric-names",
    metadata: defineOptionsResolverExtension({
      resolver: METRIC_NAME_OPTIONS,
      resolve: async ({ rpcApi, query }) => ({ items: await listMetricNames({ rpcApi, query }) }),
    }),
  }),
],
```

`ext.fullId("x")` returns `"myfeature.x"`. Passing an id that already starts with your plugin id throws. Outside the scope, `createSlotExtension`, `defineHeadless`, `defineDashboardWidget` and `defineMetadataExtension` build the same extensions from a full id; use them in `*-common` packages that export extension factories for other plugins.

> [!IMPORTANT]
> Extension ids can be persisted (dashboard widget ids in saved layouts). Renaming one is a data migration, not a refactor.

Slots a plugin owns are declared in its `*-common` and listed in the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/). To offer a slot of your own, see [Extension points](/checkstack/developer-guide/frontend/extension-points/). A per-row slot filler multiplies its cost by rows times fillers, so every value in the slot context must be referentially stable (`useMemo` arrays and objects).

### Tour, mentions and signals

Tour chapters are an extension of the tips plugin's slot, not a field of the plugin:

```tsx
extensions: [
  defineTourChapters({
    scope: ext,
    contribution: myTourContribution, // defineTourContribution(...) from your *-common
    // Optional done detection per step, keyed "<chapterId>/<stepId>".
    stepDone: { "tips.first-steps/add-item": useHasItem },
  }),
],
mentions: [
  {
    type: ITEM_MENTION_TYPE,
    label: "Items",
    toRoute: ({ id }) => resolveRoute(myfeatureRoutes.routes.detail, { itemId: id }),
  },
],
```

Cross-plugin realtime reactivity is also an extension, `ForeignSignalsSlot` (see [Signals](/checkstack/developer-guide/backend/signals/)), not a field of the plugin.

See [Tour chapters](/checkstack/developer-guide/frontend/tour-chapters/), [Mentions](/checkstack/developer-guide/frontend/mentions/) and [Signals](/checkstack/developer-guide/backend/signals/).

## Talking to the backend

`usePluginClient` turns your `Api` definition into typed hooks. Only the hooks that match the procedure's operation exist: `useGatedQuery` on a query, `useMutation` / `useGatedMutation` on a mutation. There is no plain `useQuery`: a read derives its access gate from the contract, never fires for a caller who may not call it, and returns a `GatedRead` whose `data` exists only in the `ready` state (see [Query error vs empty](/checkstack/developer-guide/frontend/list-states/#query-error-vs-empty)).

```tsx
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { Button, PageLayout, QueryBoundary, useConfirm } from "@checkstack/ui";
import { MyfeatureApi, myfeatureItemResource } from "@acme/myfeature-common";

export const MyfeatureListPage = () => {
  const client = usePluginClient(MyfeatureApi);
  const confirm = useConfirm();

  const items = client.listItems.useGatedQuery({});

  // One verdict for every row: who may read an item may not always delete it.
  const { canAccess } = useApi(accessApiRef).useResourceAccess({
    accessRule: myfeatureItemResource.rules.manage,
    objectType: myfeatureItemResource.type,
    resourceIds: (readyData(items) ?? []).map((item) => item.id),
  });

  // Mutations invalidate this plugin's queries on success: no manual refetch.
  const deleteItem = client.deleteItem.useMutation({
    toast: { ok: "Item deleted.", fail: "Could not delete the item" },
  });

  const onDelete = async (item: { id: string; name: string }) => {
    const confirmed = await confirm.confirmDelete({
      type: "item",
      name: item.name,
      loses: "Its history is deleted.",
    });
    if (confirmed) deleteItem.mutate({ id: item.id });
  };

  // Loading, denied, error (with "Try again") and empty are one ladder; a failed
  // read never renders as "No items yet".
  return (
    <PageLayout title="My feature">
      <QueryBoundary query={items} resource="items" empty={{ description: "Create the first item." }}>
        {(data) =>
          data.map((item) => (
            <div key={item.id}>
              {item.name}
              {canAccess(item.id) && (
                <Button variant="destructive" onClick={() => void onDelete(item)}>
                  Delete
                </Button>
              )}
            </div>
          ))
        }
      </QueryBoundary>
    </PageLayout>
  );
};
```

### Query invalidation

Every oRPC `useMutation()` already invalidates its own plugin's queries, so do not add `refetch()` for them. For a mutation that changes another plugin's data, call `refreshPlugin(OtherApi)` in `onSuccess`, with `const refreshPlugin = usePluginQueryInvalidation()`. An editor page that seeds local state from a query once (for example with `useInitOnceForKey`) must set `gcTime: 0` on the loader query, or stale-while-revalidate races the one-shot init. See [Query invalidation](/checkstack/developer-guide/frontend/query-invalidation/).

### Gated queries and mutations

A control the caller may not use should be hidden or disabled by the same rule the backend enforces. Use the gated variants, which fuse the call with the contract-derived verdict:

```tsx
const create = client.createItem.useGatedMutation({
  toast: { ok: doneText({ thing: "Item", done: "created" }), fail: "Could not create the item" },
});
// create.allowed and create.accessLoading come with the mutation result.

const update = client.updateItem.useGatedMutation({
  gateInput: { id: item.id }, // per-instance modes need the id the call will use
});
```

Other verdicts come from the access API of `@checkstack/frontend-api`:

| Hook | Use for |
|------|---------|
| `useProcedureAccess(procedure, input?)` | A standalone verdict derived from a contract procedure |
| `useGateAccess(gate)` | Any gate |
| `useSurfaceAccess(procedure)` | The coarse "can the user reach this management surface" decision |
| `useCanAccessType({ accessRule, objectType })` | The same decision from a rule and a resource type |
| `useResourceAccess({ accessRule, objectType, resourceIds })` | Per-row controls through `canAccess(id)` |

Offer only resources the backend will accept: use `ScopedResourcePicker` from `@checkstack/auth-frontend`, which searches and filters on the server. `PageLayout` takes an `allowed` prop for the page-level verdict. See [Frontend access gating](/checkstack/developer-guide/frontend/access-gating/).

### Smaller helpers

`@checkstack/frontend-api` also exports these:

| Helper | Use it for |
| --- | --- |
| `useOptionalApi(ref)` | An API a shared component uses when the app provides it. Returns `undefined` instead of throwing, for example in a story. |
| `createBatchLoader({ batch })` | Many components that each ask for one id. Calls to `load(id)` in the same tick become one `batch(ids)` call. |
| `createRegisteredContext(key, default?)` | A React context that a host package and a separately built plugin must share. The same key always returns the same context, even when the module is loaded twice. |
| `useDefinitionNameLookup({ namespace, requests })` | The [display names](/checkstack/developer-guide/frontend/display-names/) of many ids at once, for a sort or a chart legend. To show one name, render `DefinitionName` instead. |

```ts
import { createBatchLoader } from "@checkstack/frontend-api";

const names = createBatchLoader<string>({
  batch: async (ids) => new Map(Object.entries(await fetchNames(ids))),
});
const name = await names.load("item-1");
```

## UI components and translatable labels

Build pages from `@checkstack/ui` (`PageLayout`, `Card`, `Button`, `Dialog`, `Table`, form controls, `useConfirm`). Every new component there needs a Storybook story. A card-like container declares its own opaque background (`bg-card`, `bg-surface`), and an expensive effect (blur, infinite animation) checks `usePerformance().isLowPower` and degrades.

Labels on your definitions (`ia.label`, settings descriptors, slot metadata titles, tour chapters) are `Text`: a plain string or a `MessageRef` from `defineMessages`. Render one with `useText()`, which resolves to English in 1.0:

```tsx
import type { Text } from "@checkstack/common";
import { useText } from "@checkstack/frontend-api";

function PanelHeading({ panel }: { panel: { label: Text } }) {
  const t = useText();
  return <h2>{t(panel.label)}</h2>;
}
```

Use `resolveText` from `@checkstack/common` in pure helpers.

## Federation

A frontend plugin is built as a Module Federation remote the host loads at runtime. The scaffold's `vite.config.ts` is one line, and the build, the shared dependency set and the manifest come from it:

```ts
import { defineFederationRemote } from "@checkstack/frontend-api/federation";

export default defineFederationRemote();
```

`defineFederationRemote({ root?, entry?, sharedSet? })` takes the plugin `root` (default: the current directory), the `entry` module exposed to the host (default `./src/index.tsx`; a single-package plugin passes `src/frontend/index.tsx`), and a `sharedSet` of `"full"` (default) or `"lean"` for a prop-only renderer that uses only React and the framework API.

The host shares one copy of `react`, `react-dom`, `react-router`, `@tanstack/react-query` and `@checkstack/frontend-api` with every plugin as Module Federation singletons (one declaration that the host, the remotes and `doctor` all read), plus the code editor stack, which a remote only consumes. `@checkstack/ui` is not shared: it is bundled per plugin, and its few React contexts are unified through registered contexts, so a plugin keeps its own copy. Keep your declared ranges for the shared packages compatible with the host's; `doctor` checks this (`shared-deps`) and that your vite config builds through `defineFederationRemote`. See [Plugin federation](/checkstack/developer-guide/frontend/plugin-federation/) and [Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/#shared-frontend-dependencies).

## Dynamic loading

A frontend plugin installed or removed on the backend appears in connected browsers without a refresh. When a runtime-installed package that ships a frontend remote is installed or deregistered, the backend broadcasts `PLUGIN_INSTALLED` with `{ packageName, version }` or `PLUGIN_DEREGISTERED` with `{ packageName }`. The decision does not look at the package name. It reads the package's `checkstack.type` from the shared `plugins` row: a `frontend` package of a three-package bundle and a single-package `plugin` both have a remote, a `backend` or `common` package does not, and a plugin bundled into the host (a monorepo plugin) is never signaled. Every pod computes the same answer because the row is in the database, and the signal reaches every connected browser.

The `usePluginLifecycle` hook in the app shell listens, calls `loadSinglePlugin({ packageName, version })` (which resolves `/assets/plugins/<packageName>/@<version>/`) or `unloadPlugin({ packageName })`, and `pluginRegistry` bumps its version so routes and extensions re-render. The browser remembers which plugin id each remote registered, so unloading maps the package name back to it. A repeated install signal for the loaded version is ignored. Every version has its own asset URLs, so after an upgrade an open page replaces the plugin with the new version without a reload, and keeps the old one if the new one cannot be registered. The backend answers 404 for a version that is no longer installed. This is why a plugin module must have no import-time side effects.

## Testing

`@checkstack/test-utils-frontend` mounts a route the way the app shell does (real query layer, router, gate evaluation, toasts, confirm dialogs) and answers only the procedures you mock. The scaffold ships this test:

```tsx
import "@checkstack/test-utils-frontend/setup";
import { describe, it, expect } from "bun:test";
import {
  adminPersona,
  guestPersona,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { MyfeatureApi, myfeatureRoutes } from "@acme/myfeature-common";
import myfeaturePlugin from "../index";

describe("MyfeatureListPage", () => {
  it("lists the items for a signed-in admin", async () => {
    const view = await renderPlugin({
      plugin: myfeaturePlugin,
      route: myfeatureRoutes.routes.home,
      as: adminPersona(),
      apis: [mockApi(MyfeatureApi, { listItems: async () => [item] })],
    });
    expect(await view.findByText("First item")).toBeTruthy();
  });

  it("shows access denied to a guest and never calls the backend", async () => {
    const view = await renderPlugin({
      plugin: myfeaturePlugin,
      route: myfeatureRoutes.routes.home,
      as: guestPersona(),
      apis: [mockApi(MyfeatureApi, { listItems: async () => [item] })],
    });
    expect(view.accessDenied).toBe(true);
    expect(view.calls).toHaveLength(0);
  });
});
```

`route-audiences.ts` pins who may open each page, and `gates.test.ts` checks it with `expectGateMatrix` without a browser. `e2e/personas.e2e.ts` checks the same object against a running dev server with `expectRoutePersonas`, signing in as real seeded users through `asPersona`. Run unit tests with `bun run test`, never bare `bun test`; run e2e specs with `bun run test:e2e` against `bun run dev`. See [Frontend testing](/checkstack/developer-guide/testing/frontend-testing/) and the [integration test lane](/checkstack/developer-guide/testing/integration-lane/).

## Troubleshooting

| Symptom | Check |
|---------|-------|
| Page missing from the sidebar | The route has `ia` with a `parent`, a `label` and an `icon`, and the caller satisfies the route's `gate` |
| A team-scoped user cannot open a page | The gate is `{ anyRule }` on a manage rule; use `{ procedure }` of the writing procedure |
| 404 from the backend | The `Api` definition's plugin id matches the backend plugin id and the backend registered the router |
| Type errors on the client | The contract in `-common` is the source of truth; run `bun run typecheck` |
| A list stays stale after a mutation | The mutation belongs to a different plugin than the query; invalidate `[["otherPluginId"]]` |
| `check:ia` fails | A route is missing `ia`, uses a label that is not sentence case, or a legacy path is not recorded |

## Distributing your plugin

Pack and publish the plugin so operators can install it from the Plugin Manager. [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/) covers `plugin-pack`, `checkstack.engines`, the `doctor` checks and the CI workflow. For the dev loop, add `@checkstack/dev-server` as a dev dependency, wire `"dev": "checkstack-dev"` into your scripts and run `bun run dev`; see [Developing plugins in isolation](/checkstack/developer-guide/getting-started/plugin-development/).

## Next steps

- [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/)
- [Backend plugin development](/checkstack/developer-guide/backend/plugins/) and [Common plugin guidelines](/checkstack/developer-guide/common/plugins/)
- [How to contribute to each extension point](/checkstack/developer-guide/reference/how-to-contribute/) and the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/)
- [Plugin doctor](/checkstack/developer-guide/tooling/plugin-doctor/)
- [Display names for ids](/checkstack/developer-guide/frontend/display-names/): every plugin-defined id needs a required name and a registered display-name namespace
