---
title: "Plugin API overview"
description: "What a Checkstack plugin looks like in 1.0: package layout, registration, access, labels, AI parity, testing and tooling, with the canonical snippet for each."
---

This page describes a whole plugin, area by area: the canonical snippet for each area, its rules, and a link to the guide page that goes deeper.

The fastest way to see every area working together is to scaffold a plugin and read it. `create-checkstack-plugin` writes a single-package plugin with a real contract, router, page and tests, and the snippets below are taken from that scaffold.

```bash
bunx create-checkstack-plugin@latest my-plugin
```

## What stays stable

From 1.0 the RPC contracts, `*-common` exports, extension points, slots, routes, GitOps kinds and the SDK follow SemVer. A contract version is frozen once released, a deprecated procedure stays for at least one minor release, and a breaking contract change ships as a new version served next to the old one. The policy and the checks that enforce it are on [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/).

`checkstack.engines` (see below) is how your plugin states which hosts it supports, and `checkstack-scripts compat` tells you whether the `@checkstack/*` symbols you import still exist in a given host.

## Package layout

A third-party plugin is ONE npm package. It declares `checkstack.type: "plugin"` and exposes its three parts as entry points of the `exports` map:

```json
{
  "name": "@acme/widget",
  "type": "module",
  "exports": {
    "./common": { "import": "./src/common/index.ts" },
    "./backend": { "import": "./src/backend/index.ts" },
    "./frontend": { "import": "./src/frontend/index.tsx" }
  },
  "files": ["src", "dist", "drizzle", "!src/**/*.test.ts", "!src/**/*.test.tsx"],
  "checkstack": {
    "type": "plugin",
    "engines": "^1.0.0",
    "apiVersion": 1
  }
}
```

- `src/common` holds the contract, access rules, routes, schemas and metadata. Both other parts import it.
- `src/backend` default-exports the `BackendPlugin`. `src/frontend` default-exports the `FrontendPlugin` and is built as a Module Federation remote.
- `checkstack.engines` is a semver range of the Checkstack host release you support. The host reads it at install and at boot, before any migration runs, and refuses an incompatible plugin with a clear message. Every package outside the first-party `@checkstack/*` scope must declare it, and `doctor` flags a range with no upper bound (use `^1.0.0`, not `>=1.0.0`).
- The plugin id lives in code only: `definePluginMetadata({ pluginId, title })`. `plugin-pack` writes `checkstack.pluginId` into the packed `package.json`, and `doctor` fails when a hand-written value disagrees. Do not add the field yourself.
- The three-package form (`*-common`, `*-backend`, `*-frontend`, each with its own `checkstack.type`) is still supported and is what the built-in plugins use. Reach for it when the parts need separate versions. To scaffold it, pass `--packages`.

```bash
# Single package (default) or the three-package trio
bunx create-checkstack-plugin@latest my-plugin
bunx create-checkstack-plugin@latest my-plugin --packages
```

Inside a monorepo checkout, `bun run create <name> --single` scaffolds the single-package form and `bun run create <name>` the trio. See [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/) and [Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/#host-compatibility-checkstackengines) for the manifest in full.

## Common: metadata, access, routes and the contract

Everything the other two parts share is declared once in `src/common`, and the rest is derived from it.

### Metadata and labels

```ts
import { definePluginMetadata, defineMessages } from "@checkstack/common";

export const pluginMetadata = definePluginMetadata({
  pluginId: "widget",
  title: "Widgets",
});

// User-facing labels are `Text` = a plain string or a message reference.
export const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    widgets: "Widgets",
    create: "Create widget",
  },
});
```

Every user-facing `label`, `description` or `title` on a plugin definition (routes, settings pages, strategies, actions, capabilities, tour chapters) is `Text`: a plain English string, or a `MessageRef` from `defineMessages`. A reference carries a stable key (`widget.widgets`) plus the English default, so translations can be added later without changing any type. In 1.0 the host resolves every `Text` to its English text. In React code resolve a `Text` with `useText()` from `@checkstack/frontend-api`; in other code use `resolveText`.

### Access: one resource declaration

```ts
import { defineResource } from "@checkstack/common";

export const widgetResource = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View widgets" },
    manage: { description: "Edit widgets" },
  },
});

export const widgetAccess = widgetResource.rules;
export const widgetResourceTypes = { widget: widgetResource.type };
```

`defineResource` derives the rule ids (`widget.widget.read`), the branded resource type team grants are keyed on, and, in the backend, the resolver and default capabilities. `labelPlural` is required, because no rule finds every English plural. Add an `operate` level between `read` and `manage` when the resource has an "act on it" tier. A rule that guards no team-scopable object (a settings page) is a standalone `defineAccessRule`. See [Capabilities and rule levels](/checkstack/developer-guide/backend/capabilities/) and [Teams](/checkstack/developer-guide/backend/teams/).

### Routes carry their place in the navigation

```ts
import { createRoutes, IaNodes } from "@checkstack/common";

export const widgetRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    home: {
      path: "/",
      ia: {
        parent: IaNodes.explore,
        label: messages.widgets,
        icon: "Boxes",
      },
    },
    detail: {
      path: "/:widgetId",
      ia: { parentRoute: "home", label: "Widget" },
    },
  },
});
```

Every route declares `ia` (the type requires it): `{ parent, label, icon }` for a page users open on their own, `{ parentRoute, label }` for a detail or create page, or `{ exempt }` for a public or sign-in page. The sidebar, breadcrumbs, active state and command palette are derived from it, so a route carries no label, group or icon anywhere else. Third-party plugins mount at `/<pluginId>`; only core plugins own the flat nouns such as `/systems`. Build links with `resolveRoute(widgetRoutes.routes.detail, { widgetId })`, never a hard-coded path. When you rename a path, keep the old one working with `legacy: [...]` on the route. See [Information architecture](/checkstack/developer-guide/frontend/information-architecture/) and [Routing](/checkstack/developer-guide/frontend/routing/).

### The contract

```ts
import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";

export const widgetContract = {
  listWidgets: proc({
    userType: "user",
    access: [widgetAccess.read],
    instanceAccess: { by: "listFilter" },
    docs: { summary: "List widgets, newest first." },
    ai: {
      label: "List widgets",
      effect: "read",
      description: "List widgets, newest first. Use limit and offset to page.",
    },
  })
    .input(z.object({ limit: z.number().int().min(1).max(200).default(50) }))
    .output(z.array(WidgetSchema)),

  deleteWidget: proc({
    userType: "user",
    access: [widgetAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
    docs: { summary: "Delete a widget." },
    ai: {
      label: "Delete widget",
      effect: "destructive",
      description: "Permanently delete a widget. Find the id with {{tool:widget.listWidgets}}.",
    },
  })
    .input(z.object({ id: z.string().min(1).max(64) }))
    .output(z.void()),
};

export const WidgetApi = createClientDefinition({ plugin: pluginMetadata, contract: widgetContract });
```

`docs` and `ai` are required by type on every `user`, `public` and `authenticated` procedure. A rule that comes from `defineResource` also needs an `instanceAccess` mode, again by type. The mode decides how team grants apply:

| Mode | Use it for |
| --- | --- |
| `{ by: "id", idParam }` | One resource, authorized against the caller's grant on that id |
| `{ by: "listFilter" }` | A list or search; the caller's readable scope filters the query before limit and offset |
| `{ by: "create", teamIdParam, idField }` | A create; the owning team's grant is written for the new id |
| `{ by: "parent", type, idParam }` | An object created or changed "for" a parent resource such as a system |
| `{ by: "bulk", idsParam }` | A bulk write over an id array; the handler mutates only the authorized ids |
| `{ by: "type" }` | A utility endpoint a team-scoped manager still needs |
| `{ by: "global" }` | Deliberately not team-scoped; only the global rule decides |

Every string and array in a procedure input must be bounded (`.max()`), and an id is `ResourceIdSchema` (a non-empty string of at most 255 characters) from `@checkstack/common`. The platform audits both when your plugin boots in development and test, and `doctor` reports them.

`record`, `parentRecord` and `object` cover keyed reads and generic relation endpoints. Pick the mode deliberately: `global` locks out team-scoped users. The full reference, with the access checks that guard it, is [Teams](/checkstack/developer-guide/backend/teams/).

An update procedure takes `partialUpdate(CreateSchema)`, never `CreateSchema.partial()`: with `.partial()` a field that has a default is reset when the caller leaves it out. `mergePartialUpdate` applies the input to the stored value. See [Common plugins](/checkstack/developer-guide/common/plugins/).

### Settings

A set of settings is declared once as `defineSettings` in `*-common`. It emits the get and update procedures (with `meta.ai`, redacted reads and the access rule) and the stored shape. The settings page is a `defineSettingsPage` descriptor, and its routes are synthesized from it:

```ts
import {
  createRoutes,
  defineSettings,
  defineSettingsPage,
  mergeRoutes,
  IaNodes,
  settingsRouteMap,
} from "@checkstack/common";

// `widgetSettingsRule` is a standalone `defineAccessRule` (a settings page
// guards no team-scopable object). Spread `widgetSettings.procedures` into
// `widgetContract` so the get and update procedures exist.
export const widgetSettings = defineSettings({
  id: "widget",
  version: 1,
  schema: z.object({ enabled: z.boolean().default(true) }),
  default: { enabled: true },
  access: widgetSettingsRule,
  names: { get: "getWidgetSettings", update: "setWidgetSettings" },
  ai: {
    get: { title: "Get widget settings", description: "Get the widget settings." },
    update: {
      title: "Change widget settings",
      description: "Change the widget settings. Only the fields you pass change.",
    },
  },
});

export const widgetSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "widgets",
  group: "platform",
  label: messages.widgets,
  description: "Control how widgets behave.",
  icon: "Boxes",
  sections: [
    { id: "general", label: "General", gate: { procedure: widgetSettings.procedures.setWidgetSettings } },
  ],
});

// Combine the settings routes with the plugin's other routes.
export const widgetRoutes = mergeRoutes(
  createRoutes({
    plugin: pluginMetadata,
    routes: {
      home: {
        path: "/",
        ia: { parent: IaNodes.explore, label: messages.widgets, icon: "Boxes" },
      },
      // ... detail and the other pages
    },
  }),
  settingsRouteMap(widgetSettingsPage),
);
```

Configuration lives under Settings, one page per descriptor, in the audience section that fits (`personal`, `organization`, `platform`). Never hand-write a settings `RouteSpec`. A settings section shows only what the caller can change, so its gate names the procedure that writes. See [Plugin settings](/checkstack/developer-guide/backend/settings/) and [Settings pages](/checkstack/developer-guide/frontend/settings/).

## Backend registration

A backend plugin is `createBackendPlugin` with a `register(env)` that declares everything and one `registerInit` whose `init` builds services and contributes to extension points. There is no second phase to hold state in module-level variables: `init` returns whatever `afterPluginsReady` needs and it arrives typed as `initResult`.

```ts
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { widgetResource, widgetSettings, pluginMetadata, widgetContract } from "../common";
import * as schema from "./schema";
import { createWidgetRouter } from "./router";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerResource({ resource: widgetResource });
    env.registerSettings({ definition: widgetSettings });

    env.registerInit({
      schema,
      deps: { rpc: coreServices.rpc, logger: coreServices.logger },
      init: async ({ database, rpc }) => {
        rpc.registerRouter({ router: createWidgetRouter({ database }), contract: widgetContract });
      },
    });
  },
});
```

Each helper replaces something you would otherwise write by hand:

- **`env.registerResource({ resource, inherits? })`** registers the rules, the team-access inheritance and (through the returned `registration.provide({ resolver, links })` in `init`) the name resolver Teams uses to show grants.
- **`registerInit({ clients })`** declares the other plugins you call over RPC, such as `{ catalog: CatalogApi, notifications: optional(NotificationApi) }`. The host initializes them first, hands you typed clients in `init` and `afterPluginsReady`, and tolerates an `optional` plugin being absent.
- **`env.getExtensionPoint(x)`** returns a handle already bound to your plugin, so `register(def)` takes one argument and never your metadata. Contributions made before the owner is up are buffered and replayed. See the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for every point and the plugin pages for examples.
- **`env.registerJob({ id, label, cron | intervalSeconds, run })`** runs once per tick across all pods. **`env.registerWorker({ id, label, payload, handler })`** parses each job with the `payload` zod schema and returns a typed `enqueue`; a job that does not match is failed without retries. `label` says what the job does in plain words ("Delete unused files") and is what the job list shows. Queue names, consumer groups and schedule keys are derived from your plugin id.
- **`env.registerSettings({ definition, onChange })`** implements the procedures of a `defineSettings` declaration. Read a value in a handler with `settings.get(def)` from `coreServices.settings`.
- **`env.onUserDeleted({ handler })`** cleans up after a deleted user in a transaction on your own schema.
- **`env.registerReadinessCheck({ name, label?, check })`** adds a probe to `/.checkstack/ready`, named after your plugin and removed when it is uninstalled. **`env.registerCleanup({ name, run })`** releases what you hold on uninstall and shutdown.

### Rules of the backend API

- **One typed object per call.** Every helper takes a single object: `registerService({ ref, impl })`, `emitHook({ hook, payload })`, `queue.enqueue({ data, options })`, `cache.set({ key, value, ttlMs })`, `notFound({ what: "Item", id })`. A new option is a new optional property, so it never breaks your calls.
- **One word per concept.** `label`, `description`, `icon`, `id`, `order` and `testConnection` mean the same everywhere. The table is on [Registries](/checkstack/developer-guide/backend/registries/#names).
- **Labels are `Text`.** A label is a plain string or a message reference. Resolve one with `resolveText` before you show it yourself.
- **Declare in `register`, build and contribute in `init`.** `env.getExtensionPoint` throws in `register()`, and declaring something after `register()` has returned is an error. `register` may be `async`; the loader awaits it before it orders the plugins.
- **You offer and emit only what is yours.** The id of a service, extension point, hook or top-level HTTP segment starts with your plugin id, a service has one provider, and you emit only your own hooks.
- **Write the local id.** `register({ id: "nats", ... })` is stored as `<your plugin id>.nats`. An id that already starts with your plugin id is taken as it is; any other id with a dot is refused, and so is a second registration of the same id. See [How to write an id](/checkstack/developer-guide/backend/registries/#how-to-write-an-id).
- **A contribution leaves with its plugin.** `register` on an extension point returns nothing: the host removes your definitions, jobs and subscriptions when the plugin is uninstalled.
- **A resource your contract team-scopes must be registered** with `env.registerResource`. The host refuses to start a plugin that forgot it.

An installed plugin runs on the platform's own copy of `@checkstack/*`, `zod`, `drizzle-orm` and `@orpc/*`. Declare version ranges for these packages that include the platform's versions, and never ship a `node_modules` folder. `@checkstack/backend-api` does not re-export zod: write `import { z } from "zod"` and list `zod` in `dependencies`.

Every error about a plugin has a code, such as `[CSP410]`, that [Boot rules and errors](/checkstack/developer-guide/reference/boot-rules/) explains.

### Hooks, jobs and workers

- **A subscription names its mode.** `onHook` and `eventBus.subscribe` take `mode: "work-queue"` or `"broadcast"`, and `onEntityChanged` takes the same choice as `delivery`. Choose `work-queue` for everything that writes or calls out. See [Subscribe and choose a mode](/checkstack/developer-guide/backend/hooks/#subscribe-and-choose-a-mode).
- **Handlers are idempotent.** A failing worker or work-queue listener is retried; `meta.eventId` and `job.id` stay the same for every delivery.
- **Work says how old it may be.** `staleAfterSeconds` is required on `registerWorker` and on every work-queue subscription. Use `OUTWARD_STALE_AFTER_SECONDS` for what tells somebody or starts something, and `"never"` for cleanups. See [Old jobs](/checkstack/developer-guide/backend/queue-system/#old-jobs).
- **`reason` says why you are stopped.** In `registerCleanup`, `"upgrade"` means that another version of your plugin takes over: stop what runs in this process and keep shared data. See [Upgrading and downgrading](/checkstack/developer-guide/architecture/plugin-distribution/#upgrading-and-downgrading).

### Services and secrets

- **Calls to other systems** go through `outboundNetworkRef`, so the proxy and the certificates of the instance apply. See [Services and calls between plugins](/checkstack/developer-guide/backend/services/#call-an-external-http-api).
- **Secrets are protected at any depth.** `secret()` may sit in nested objects, arrays, records and unions. A read removes the value, and a save that leaves the field out keeps the stored one. An array item that holds a secret needs an `id` field if people may edit it without entering the secret again.
- **Three entry points.** `@checkstack/backend-api` holds what a plugin needs, and `@checkstack/backend-api/sandbox` runs scripts. `/host` is for the platform's own plugins; if you think you need it, the platform is missing an extension point (see [Host services](/checkstack/developer-guide/backend/services/#host-services)).
- **Contracts have their own packages.** Depend on the `*-backend-api` package of a platform plugin, never on its `*-backend`.
- **A renamed plugin keeps its data** when you list its old ids in `previousPluginIds` (see [Rename a plugin](/checkstack/developer-guide/backend/drizzle-schema/#rename-a-plugin)).
- **Own metrics** take one object per call: `getPlatformMeter().createCounter({ name, description, unit })`, then `counter.add({ value: 1, attributes })`. See [Observability](/checkstack/developer-guide/backend/observability/).

### Routers

Implement a contract with `implementContract`. It returns the builder with the correlation and authorization middleware already applied, so a handler cannot run for a caller the contract does not admit, and a missing middleware is not a mistake you can make.

```ts
import {
  type ContractRouter,
  type SafeDatabase,
  implementContract,
  readScopeOf,
  readScopeSql,
} from "@checkstack/backend-api";
import { widgetContract } from "../common";
import type * as schema from "./schema";
import { widgets } from "./schema";

const os = implementContract(widgetContract);

export function createWidgetRouter({
  database,
}: {
  database: SafeDatabase<typeof schema>;
}): ContractRouter<typeof widgetContract> {
  return os.router({
    listWidgets: os.listWidgets.handler(async ({ input, context }) => {
      // `listFilter`: apply the caller's scope IN the query, so pages and
      // totals count only the widgets they may read.
      const scope = readScopeOf({ context });
      return await database
        .select()
        .from(widgets)
        .where(readScopeSql({ scope, column: widgets.id }))
        .limit(input.limit);
    }),
    // ...
  });
}
```

Annotate the return type with `ContractRouter<typeof contract>`, as above, so the emitted declaration stays portable. Authorization a mode cannot express stays in the handler and needs a behavioral test per kind of caller (see [Testing](#testing)).

### The signed-in user

`context.user` of a signed-in person is a `RealUser`: `id`, `email`, `name`, `accessRules`, `roles`, `teamIds` and `credential`. `credential` is set when a personal access token or an OAuth token signed the request in; check it before you let a request create another credential:

```ts
if (user.credential) {
  throw new ORPCError("FORBIDDEN", { message: "Do this in the app, not with a token." });
}
```

### Contract versions and snapshots

Each plugin contract has its own version (default `1`), served at `/api/<pluginId>/v1/...` with the unversioned paths as a permanent alias of v1. Set `apiVersion` on the plugin metadata to change the current version, and register a second router with `rpc.registerRouter({ router, contract, version: 2 })` next to the old one. Never edit a released version: add a field only as optional, and ship a breaking change as a new version. Details and the `deprecated` marker are on [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/).

Database migrations are managed with Drizzle and are append-only. `bun run generate` (`checkstack-migrate-generate`) writes the next migration from `schema.ts`; never edit an applied one. See [Drizzle schema](/checkstack/developer-guide/backend/drizzle-schema/).

## Frontend registration

A frontend plugin is `createFrontendPlugin` with a list of routes, each with a lazy `load` and ONE `gate`:

```tsx
import { createFrontendPlugin } from "@checkstack/frontend-api";
import { widgetRoutes, pluginMetadata, WidgetApi } from "../common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: widgetRoutes.routes.home,
      load: () =>
        import("./components/WidgetListPage").then((m) => ({
          default: m.WidgetListPage,
        })),
      gate: { procedure: WidgetApi.contract.listWidgets },
    },
  ],
});
```

- **One `gate` per route.** A `Gate` is serializable data: `{ procedure }`, `{ anyRule }`, `{ signedIn }`, `{ managesAnyTeam }`, `{ inAnyTeam }`, `{ public }`, and `{ all }` or `{ any }` to combine them. The same gate guards the route, shows its sidebar entry and its command palette result, so they cannot disagree. Gate on the procedure the page calls: `{ procedure }` derives the rule and the team capability from the contract, so a team-scoped user is let in exactly when the backend will let them in. See [Frontend access gating](/checkstack/developer-guide/frontend/access-gating/).
- **Navigation comes from `ia`** in your `*-common` routes. A frontend route spec adds no label, icon or menu entry.
- **Settings pages** register the descriptor and its page body under `settings: { pages: [{ descriptor, sectionLayout, load }] }`. There is no `routes` entry for them.
- **Slots** are filled with `ext.slot(Slot, { id, component })` from an `extensionScope({ plugin: pluginMetadata })`, which prefixes your ids. `defineMetadataExtension`, `defineHeadless` and `defineDashboardWidget` cover slots that need no component or a dashboard card. A slot mounted per list row declares a `contextKey` when it is created. See [Frontend extension points](/checkstack/developer-guide/frontend/extension-points/).
- **`useInitOnceForKey` takes one object:** `useInitOnceForKey({ value, key, onInit })`.
- **`<Tip>` and `<TipBanner>` require a `gate`.** Name the procedure of what the tip suggests, or `{ open: "<why everybody may see it>" }`.
- **Times and durations** come from one formatter each: `formatRelativeTime(date)` for "5 min ago" (`{ style: "long" }` in a sentence) and `formatDuration` for a length of time. `InstanceScopeBanner` takes `{ scope, subject }`. See [Theming and UI](/checkstack/developer-guide/frontend/theming/).
- **Other fields** are optional and plain: `redirects` for query-aware old URLs, `mentions`, and `apis` (omit it when you provide none). An entry of `apis` is `defineApi({ ref, factory })`.
- **Reads and writes have Checkstack's own options.** `{ keepPrevious: true }` keeps the last data while new data loads, `{ refetchInterval: (data) => ... }` polls, `{ signalScope: "plugin" }` reloads on any signal of the plugin, and `retry: false` reports the first failure (the app owns the retry policy otherwise). `usePluginQueryInvalidation()` reloads another plugin's reads, and `client.getX.useCachedRead(input)` with `patch` and `invalidate` makes an optimistic update.
- **Every picker uses `null` for "nothing selected"**, both in `value` and in `onValueChange`. Keep the selection in `useState<string | null>(null)`, and send `value ?? undefined` for an optional field.
- **UI kit props use one word per thing**, such as `value` with `onValueChange`, `ariaLabel`, `pending` and `tone`. See [Names of props](/checkstack/developer-guide/frontend/ui-kit/#names-of-props).

See [Query invalidation](/checkstack/developer-guide/frontend/query-invalidation/) and [Optimistic updates](/checkstack/developer-guide/frontend/optimistic-updates/).

In components, `usePluginClient(WidgetApi)` gives a typed client. Queries and mutations invalidate your own plugin's queries on success, and a mutation can report its outcome with `useMutation({ toast: { ok, fail } })`. A delete confirmation is `const { confirmDelete } = useConfirm()` and `if (await confirmDelete({ type, name, loses })) ...`. See [Frontend plugins](/checkstack/developer-guide/frontend/plugins/).

### Federation helper

The frontend part is built as a Module Federation remote, and the host shares one copy of React, the router, the query client and the framework API with it. Your `vite.config.ts` is one line:

```ts
import { defineFederationRemote } from "@checkstack/frontend-api/federation";

export default defineFederationRemote({ entry: "./src/frontend/index.tsx" });
```

The shared set is single-sourced with the host, so there is nothing to keep in sync. `doctor` fails a config that does not build through `defineFederationRemote`. See [Frontend plugin federation](/checkstack/developer-guide/frontend/plugin-federation/).

## AI parity

Anything a user can see or change in the UI, an AI agent (the built-in assistant and external MCP clients) must be able to do with the same permissions and validation. In practice:

1. Every procedure declares `ai`: `{ label, effect, description }` for a read, mutate or destructive procedure, `{ handTool }` when a cross-procedure workflow covers it, or a deliberate `{ exclude: "reason" }`. A `mutate` or `destructive` effect generates the mutation tool, its dry run and its confirm card from the procedure itself.
2. Descriptions use the words a user would search for, and name the discovery tools with `{{tool:<plugin>.<name>}}` placeholders.
3. A pluggable surface lists what is available on this instance through a read tool instead of prose. Contribute a guidance section through `aiGuidanceExtensionPoint` to say how to do the task well.
4. Something non-trivial to create goes through a `mutate` tool whose dry run validates the whole draft and returns every issue at once, so the user confirms on a card. Editing uses the same tool with a before and after diff.

`checkstack-scripts doctor` fails a procedure without `ai` or `docs`. See [Registering AI tools](/checkstack/developer-guide/ai/registering-tools/) and [Propose and apply](/checkstack/developer-guide/ai/propose-apply/).

## Testing

A scaffolded plugin ships a real test for each part, and each one runs the production code path rather than a mock of it.

- **Backend.** `createTestPlugin({ plugin })` from `@checkstack/test-utils-backend` runs your real `register()` and `init()` against fake core services. `callRouter` and `callRouterError` call a procedure through the real middleware chain as a principal you pick (`userPrincipal`, `teamPrincipal`, `adminPrincipal`, `anonymousPrincipal`, `servicePrincipal`), which is how you pin the allow and deny verdict of each kind of caller.

```ts
import { createTestPlugin, callRouterError, userPrincipal } from "@checkstack/test-utils-backend";

const t = createTestPlugin({ plugin: widgetBackend });
await t.init();
const router = t.routerAt<ReturnType<typeof createWidgetRouter>>();

const error = await callRouterError({
  procedure: router.listWidgets,
  input: { limit: 10 },
  as: userPrincipal({ id: "nobody", rules: [] }),
});
expect(error).toMatchObject({ code: "FORBIDDEN" });
```

- **Frontend.** `renderPlugin({ plugin, route, as, apis })` from `@checkstack/test-utils-frontend` mounts a route the way the shell does (real query layer, router, gate evaluation, toasts) and answers the procedures you mock with `mockApi(WidgetApi, { ... })`. Pick the viewer with `as: adminPersona()`, `userPersona(...)`, `teamPersona(...)` or `guestPersona()`.
- **Gate matrix.** `expectGateMatrix({ plugin, expected, nav })` evaluates every route's gate for each persona without a browser and prints the whole matrix when one changes. The scaffold keeps the expectation in `src/frontend/route-audiences.ts`.
- **Playwright personas.** `e2e/personas.e2e.ts` imports `test`, `asPersona` and `expectRoutePersonas` from `@checkstack/test-utils-frontend/playwright` and checks the same `routeAudiences` object against a running dev server, with each persona a real seeded user. `bun run test:e2e` runs it.

See [Backend utilities](/checkstack/developer-guide/testing/backend-utilities/) and [Frontend testing](/checkstack/developer-guide/testing/frontend-testing/).

## Tooling

| Tool | What it does |
| --- | --- |
| `checkstack-dev` | Runs the whole platform with your plugin next to it. `--as admin\|editor\|viewer\|guest` runs as a seeded persona through the production auth path, and you can switch persona live from the badge in the page. With no database configured it starts an embedded Postgres; `--embedded-db` forces it and `--db-url` points elsewhere. |
| `checkstack-scripts doctor` | Audits the plugin: manifest, layering, `checkstack.engines`, shared dependencies, plugin id, metadata, AI exposure, API docs, input bounds, IA placement, gate capabilities and config bounds. See [Plugin doctor](/checkstack/developer-guide/tooling/plugin-doctor/). |
| `checkstack-scripts compat` | Checks that the `@checkstack/*` symbols you import still exist in the installed host (each host package ships an `exports-snapshot.json`). `--against <dir>` checks another host version, `--strict` fails on a package without a snapshot. Run it in CI. |
| `checkstack-scripts plugin-pack` | Runs `doctor`, typechecks and lints, builds the frontend remote and packs one `.tgz` to publish to npm or install from the plugin manager. `--validate-only` stops after the audit and `--skip-checks` skips the typecheck and lint when CI already ran them. (`--bundle` is for the three-package form only.) |

Run `doctor` and `compat` before you publish, and again when you move to a newer host release. A plugin that passes `doctor` is safe to pack.

## Where to go next

- The extension points and slots you can contribute to: [Extension catalog](/checkstack/developer-guide/reference/extension-catalog/).
- Develop against a live host from your own repo: [Developing plugins in isolation](/checkstack/developer-guide/getting-started/plugin-development/).
- Contribute your first plugin from scaffold to published: [Write your first plugin](/checkstack/developer-guide/getting-started/first-plugin/) and [How to contribute](/checkstack/developer-guide/reference/how-to-contribute/).
- Backend and frontend structure in depth: [Backend plugins](/checkstack/developer-guide/backend/plugins/) and [Frontend plugins](/checkstack/developer-guide/frontend/plugins/).
