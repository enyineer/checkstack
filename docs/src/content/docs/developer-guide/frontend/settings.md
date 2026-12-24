---
title: "Settings descriptors"
description: "How a plugin contributes a settings page or section once, for the Settings UI, the command palette and the findSettings agent tool."
---

This page describes how a settings page appears in the app. To store and validate the settings themselves, see [Settings storage](/checkstack/developer-guide/backend/settings/).

Settings live under `/settings` in four groups: Personal (every signed-in user), Organization (admins and team managers), Platform (the people who run the servers) and Installation (what this installation is: version, updates, usage reports). A plugin describes its settings page ONCE as data in its `*-common` package. The same descriptor drives the Settings navigation, the command palette's "Settings" results, the `command.findSettings` agent tool and the RLAC audit in `bun run check:manage-capabilities`.

## Define a page

Put the descriptor in `<plugin>-common/src/settings.ts` and export it:

```ts
import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { secretsContract } from "./rpc-contract";

export const secretsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "secrets", // served at /settings/secrets
  group: "organization",
  label: "Secrets",
  description: "One list for health checks, automations, integrations and GitOps.",
  icon: "KeyRound", // any Lucide icon name
  // Route keys and old URLs of the page (see "Routes are synthesized").
  routes: { page: "home", legacy: ["/secrets"] },
  subRoutes: [
    {
      path: "/secret/:name", // a word in front, so a secret may be called "list"
      label: "Secret",
      key: "detail",
      legacy: ["/settings/secrets/:name"],
    },
  ],
  keywords: ["credentials", "rotate"],
  order: 3,
  sections: [
    {
      id: "list", // deep link /settings/secrets/list
      label: "Secrets",
      // Change-level: the manage rule, or a team owner/editor/creator grant.
      // Both come from the contract procedure that creates a secret.
      gate: { procedure: secretsContract.createSecret },
      fields: [{ id: "rotate-every-days", label: "Replace every (days)" }],
      aiTools: ["secrets.listSecrets", "secrets.updateSecretPolicy"],
    },
  ],
});
```

`defineSettingsPage` returns the descriptor with its literal types kept (route keys and sub-route params stay typed). It validates at module load: kebab-case ids, unique section and field ids, at least one gate clause per section, no sub-route that collides with a section id, and `aiTools` in `<pluginId>.<procedure>` form. The form is only a shape check: `bun run check:ai-surface` also builds the real AI tool set and fails when an `aiTools` name does not resolve to a registered tool or alias (a typo, a renamed procedure, or a procedure marked `ai.exclude`).

Another plugin can add a section to an existing page with `defineSettingsSection({ pageId, pluginId, section })`.

## Routes are synthesized

You never hand-write a `RouteSpec` for a settings page. The descriptor produces every route, with the IA placement (the node of its `group`), label, icon, order, keywords, legacy paths and gate taken from it:

| Route | Path | Key |
| --- | --- | --- |
| Page | `/settings/` plus the page id, e.g. `/settings/access` | `routes.page`, default the page id in camelCase |
| Section deep link | the page path plus `/:section`, e.g. `/settings/access/:section` | `routes.section`, default `<page key>Section` |
| Dedicated section page | `/settings/<id>/<section id>` | `section.route.key` |
| Sub-page | the page path plus the sub-route's `path`, e.g. `/settings/secrets/secret/:name` | `subRoutes[].key` |

A sub-page sits below the page in the breadcrumbs. Set `parent` to the key of another sub-route declared before it to nest it there instead, for example a full-page editor below the list it edits. Set `gate` when the sub-page needs a stricter rule than the page, typically the procedure the page saves with:

```ts
// integration-common/src/settings.ts (excerpt)
subRoutes: [
  { path: "/provider/:providerId", label: "Connections", key: "connections" },
  {
    path: "/provider/:providerId/new",
    label: "New connection",
    key: "connectionCreate",
    parent: "connections", // Integrations / Jira / New connection
    gate: { procedure: integrationContract.createConnection },
  },
],
```

Route ids are stored (starred pages, findability counters), so a page that already shipped keeps its keys through `routes`, `section.route` and `subRoutes[].key`; a new page needs none. `legacy` on `routes`, `section.route` and each sub-route lists the old absolute paths that redirect there.

```ts
// script-packages-common/src/settings.ts (excerpt)
routes: { page: "settings", section: "section", legacy: ["/script-packages"] },
sections: [
  { id: "packages", label: "Packages", gate: { anyRule: [scriptPackagesAccess.manage] } /* ... */ },
  {
    id: "sandbox",
    label: "Sandbox",
    gate: { anyRule: [scriptSandboxAccess.manage] },
    // Served by its own page at /settings/script-packages/sandbox.
    route: { key: "sandbox", legacy: ["/script-packages/sandbox"] },
  },
],
```

Expose the routes to callers with `settingsRouteMap`, so `resolveRoute(secretsRoutes.routes.detail, { name })` keeps checking its params:

```ts
// secrets-common/src/routes.ts
import { settingsRouteMap } from "@checkstack/common";
import { secretsSettingsPage } from "./settings";

export const secretsRoutes = settingsRouteMap(secretsSettingsPage);
```

A plugin with other routes combines the two with `mergeRoutes(createRoutes(...), settingsRouteMap(page))`.

> [!NOTE]
> A sub-route starts with a word, never with a lone parameter: `/secret/:name`, not `/:name`. A lone parameter has the shape of a section address, so an item called "storage" would open the section of that name. `defineSettingsPage` rejects it, and a sub-route that equals a section address, with a message that names both. `bun run check:ia` and `checkstack-scripts doctor` find the same collision between a settings section and any other route.

The page route is guarded by the union of its sections' gates (`settingsPageGate`: any section's gate), a dedicated section route by that section's gate, and a sub-route by its own `gate` or, by default, the page's. A settings route therefore always has a gate.

## Gates

A section's `gate` is the same `Gate` value routes use (see [Access gating](/checkstack/developer-guide/frontend/access-gating/)), evaluated by `evaluateGate`:

| Clause | Visible when |
| --- | --- |
| `{ procedure }` | The caller may call this contract procedure: it holds the rule, or a team role strong enough for the rule's level on an object of the type (the preferred form) |
| `{ anyRule: [rule, ...] }` | The caller holds at least one global rule |
| `{ signedIn: true }` | Any signed-in user (personal pages) |
| `{ inAnyTeam: true }` | The caller is a member of at least one team (read-only: Personal pages only) |
| `{ managesAnyTeam: true }` | The caller manages at least one team (a team manager can change their team's members) |
| `{ public: true }` | Everyone |
| `{ all: [...] }` / `{ any: [...] }` | Every / at least one of the nested gates |

A page is visible when at least one of its sections is. The backend still authorizes every call; the gate only decides what is shown.

## Settings show only what you can change

An Organization or Platform page appears (settings menu, settings search, the command palette, `command.findSettings`, the sidebar entry and the route guard) only when the caller can CHANGE something on it. So a section gate never names a read-level rule:

- Gate on the manage-level rule (`{ anyRule: [...] }`; or `operate` when the operate action is itself a change, such as triggering a GitOps sync), or on the contract `procedure` that WRITES (for example `authContract.updateCustomRole`, not `getRoles`).
- For a team-scopable type use the `{ procedure }` gate of the write procedure instead of a bare rule, so a team owner, editor or creator with no global rule still sees the page. Never drop team-scoped access when you tighten a gate.
- A section a person can only read is hidden. A page with no changeable section is hidden, and its route renders the standard "Access denied" page when opened by URL: the page's name, one reason and who to ask. Both sentences are derived from the gate by `describeWhoCanOpen({ gate })` (the settings shell and the route guard use the same function): `reason` names the right ("You need the right to manage secrets to open this page."), `ask` names who can give it ("Ask an administrator or the team that owns it." when a team grant also opens the page). Never write them per page.
- Read access stays where the data is used: do NOT narrow a read rule or procedure (secret pickers, integration pickers and sync status keep working). Only the settings surfaces change.
- A plain team member cannot change a team, so there is no `inAnyTeam` gate on an Organization page. Teams and access uses `managesAnyTeam`, and Profile shows a read-only "Your teams" section for members.

- A page placed UNDER an Organization or Platform page (`ia: { parentRoute: <a settings route> }`) carries the settings trail in its breadcrumbs, sidebar highlight and palette entry, so it follows the same rule. A page readers open (a stream detail page, for example) belongs under the explore or landing page they reach it from, not under the settings list that configures it.

`bun run check:manage-capabilities` runs `auditSettingsChangeGates` over every descriptor, contributed section and sub-route with its own gate, and `auditSettingsTreeRoutes` over every route whose IA trail passes through Organization or Platform settings. Both judge a gate by its structure (`auditChangeLevelGate`): every alternative of an `any` must be change-level, and an `all` is change-level when one of its clauses is. A clause is change-level when it is an `operate` or `manage` rule, a mutation procedure or a procedure on an `operate`/`manage` rule, or `managesAnyTeam`; a read rule, a read-only query procedure, a procedure with no rule, `inAnyTeam`, `signedIn` and `public` admit readers and fail the check. There is no allowlist. `scripts/settings-visibility.test.ts` evaluates the real descriptors for a global manager, a team-scoped manager, a read-only Viewer, a plain member and an anonymous caller, and `scripts/gate-visibility-matrix.test.ts` pins every route and section gate.

> [!IMPORTANT]
> A section gated on a bare `{ anyRule }` manage rule of a team-scopable type shows nothing to team-scoped managers. Use a `{ procedure }` gate (or add one to an `any`). `bun run check:manage-capabilities` audits every exported descriptor and route (`auditGateCapabilities`) and fails CI on a team-scopable rule with no procedure gate.

## Register it

Register the page from the plugin's backend so the palette and agents can find it. Contribute it through the command plugin's `searchProviderExtensionPoint` in your `init` (an extension point is available from `init`, not from `register`):

```ts
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";

env.registerInit({
  deps: {},
  init: async () => {
    env.getExtensionPoint(searchProviderExtensionPoint).register({
      settings: { pages: [secretsSettingsPage] },
    });
  },
});
```

The command registry resolves pages per caller: `command.search` appends `type: "setting"` results (category "Settings", subtitle = breadcrumb, route = deep link) and `command.findSettings` returns the visible pages, sections, deep links and `aiTools`, so an agent can answer "where do I change X" and then call the right tool.

### Runtime keywords

Some words a person searches for are only known at runtime, for example the name of a secret store a backend plugin registered ("vault"). Do not hard-code them on the descriptor; derive them with `settings.keywords`, a cheap synchronous function the registry reads on every lookup:

```ts
env.getExtensionPoint(searchProviderExtensionPoint).register({
  settings: {
    pages: [secretsSettingsPage],
    // Every registered backend's id and label, e.g. "vault" and "HashiCorp Vault".
    keywords: () => [
      {
        pageId: secretsSettingsPage.id,
        sectionId: "storage",
        keywords: backends.list().flatMap((b) => [b.id, b.label]),
      },
    ],
  },
});
```

A plugin may add keywords only to pages it owns or sections it contributes; other contributions are ignored. The palette and `command.findSettings` match them directly, and the Settings search box loads them with `command.getSettingsKeywords` (only for the pages and sections the caller can open) and merges them with `applySettingsKeywords` from `@checkstack/common`. Derive the words from state every pod builds the same way at boot (a plugin registry), never from a per-pod cache.

A host-owned core feature without a backend plugin (api-docs, the plugin manager) cannot contribute through `searchProviderExtensionPoint`. `command-backend` registers those descriptors itself in `host-settings.ts`; add yours there only when the page truly has no backend.

## Render it in the frontend

Register the same descriptor on the frontend plugin together with the page body. There is no `routes` entry: the routes come from the descriptor. `load` is the page body, rendered at the page path and its `/:section` deep link (for example `/settings/access` and `/settings/access/:section`). Pick a section layout: `tabs` (one section at a time, each with its own URL) or `stack` (all visible sections on one scrolling page).

```ts
import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  gitopsLegacyRedirects,
  gitopsSettingsPage,
  gitopsKindRegistrySection,
} from "@checkstack/gitops-common";

export const gitopsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  redirects: [...gitopsLegacyRedirects],
  settings: {
    pages: [
      {
        descriptor: gitopsSettingsPage,
        sectionLayout: "tabs",
        load: () => import("./pages/GitOpsPage").then((m) => ({ default: m.GitOpsPage })),
      },
    ],
    sections: [
      {
        contribution: gitopsKindRegistrySection,
        load: () =>
          import("./pages/KindRegistryPage").then((m) => ({ default: m.KindRegistryPage })),
      },
    ],
  },
});
```

A page registration also takes `sectionLoads` (the body of each section that declares `route`, by section id), `subRouteLoads` (the body of each sub-route, by its `path`) and `scope` (the global scope controls its routes show). Secrets, for example, registers:

```tsx
subRouteLoads: {
  "/secret/:name": () =>
    import("./pages/SecretDetailPage").then((m) => ({ default: m.SecretDetailPage })),
},
```

Inside the page, wrap the content in `SettingsPageLayout` (it renders the title, description and section tabs from the descriptor; on a sub-route of the page, such as an editor, the tabs are left out) and render each section only when the shell shows it:

```tsx
const showProviders = useSettingsSectionShown("providers");

return (
  <SettingsPageLayout title="GitOps" loading={accessLoading} allowed={canRead}>
    {showProviders && (
      <SettingsSection id="providers" title="Providers">
        <ProviderList />
      </SettingsSection>
    )}
  </SettingsPageLayout>
);
```

`loading` and `allowed` belong together: a verdict that is still loading reads as "no", so the types ask for both or neither.

### Two widths

`width` picks how wide the page is. There are only two widths under `/settings`:

| `width` | Use it for |
| --- | --- |
| `"form"` (default) | Fields and short lists, in one readable column |
| `"table"` | A page that is mainly a table |

```tsx
<SettingsPageLayout title="API tokens" width="table" loading={loading} allowed={allowed}>
  <DataTable
    data={tokens}
    columns={columns}
    noun={{ singular: "token", plural: "tokens" }}
    getRowId={(token) => token.id}
  />
</SettingsPageLayout>
```

A `SettingsSection` is already a card. Never put a `Card` on a settings page; group fields inside a section with a `Panel`. When a page shows one section and its own description, the section leaves out its title and description, so nothing is said twice. Pass `keepTitle` when the title says something the page title does not.

### The button of a tab

Each tab of a page can have its own "New x" button. Report it from the tab's component with `usePageCreateAction`, and it appears in the page header, where every page has it:

```tsx
usePageCreateAction(canCreate && <Button onClick={open}>New team</Button>);
```

### Send somebody to a settings page

Use `SettingsLink` from `@checkstack/ui` when a text names a settings page. It takes the descriptor, so the name and the address cannot go stale, and it renders plain text for a person who may not open the page:

```tsx
<p>Add a connection in <SettingsLink page={integrationSettingsPage} />.</p>
```

A list page without tabs puts its "Create x" call to action in `createAction` (forwarded to `PageLayout`), and keeps its other header controls (a follow button, "Events") in `actions`. An `EmptyState` that carries the same create action sets `ownsCreateAction`; the header `createAction` is then hidden while that empty state is mounted, so "Create satellite" appears once, and it returns as soon as the list has a row. No page flag is needed:

```tsx
const satellites = client.listSatellites.useGatedQuery();

<SettingsPageLayout
  title="Satellites"
  actions={<FollowButton everything alertType={alertType} />}
  createAction={canManage ? createButton : undefined}
>
  <QueryBoundary
    query={satellites}
    resource="satellites"
    empty={<EmptyState title="No satellites yet" actions={createButton} ownsCreateAction />}
    isEmpty={(data) => data.satellites.length === 0}
  >
    {(data) => (
      <DataTable
        data={data.satellites}
        columns={columns}
        noun={{ singular: "satellite", plural: "satellites" }}
        getRowId={(satellite) => satellite.id}
      />
    )}
  </QueryBoundary>
</SettingsPageLayout>
```

A section title must differ from the page title: the settings shell already renders the page title as the single `h1`, so a `SettingsSection` that repeats it ("Secrets" under "Secrets") says it twice. Name the section for what it holds ("All secrets"). The `settings-titles.spec.ts` E2E guard crawls every settings page and fails when two headings of a page read the same.

`useSettingsPage()` returns the resolved view (visible sections, the active section and each section's `href`) when a page needs more than a yes/no per section.

A page may own sub-routes below its path that are not sections, such as `/settings/plugins/install` or `/settings/integrations/provider/<provider>`. On a sub-route the view's `subRoute` flag is set, and `SettingsPageLayout` shows the `title` and `description` you pass instead of the page's, so the sub-page does not read as its parent:

```tsx
<SettingsPageLayout title="Install plugin" description="From npm or a tarball.">
  {/* ... */}
</SettingsPageLayout>
```

## Contribute a section to another page

A contributed section is addressed by the target page id, so the contributor never imports the page owner. Two shapes:

- **With `load` and no route**: the frontend registration carries a lazy component, and the host page renders it through `<SettingsContributedSections pageId="..." />`. Example: the cache plugin's Cache section on Queue and cache, and the Tips section on Appearance.
- **With `section.route`**: the section owns its own route below the page path (for example `/settings/telemetry/log-streams`), and its `load` is the body of that page. The route is placed under the host page's route; it is dropped when the host page is not registered. The section's page component uses `SettingsPageLayout` with the host page's title, so the tabs stay the same. Example: the stream lists on Telemetry and the kind registry on Developer tools.

Register the contribution on the backend too (`env.getExtensionPoint(searchProviderExtensionPoint).register({ settings: { sections: [...] } })`). The registry drops a section whose page is not registered.

## Test it

`expectGateMatrix` evaluates the gates of every page your plugin serves, for an admin, an editor of the team, a viewer and a guest. Name each page, the synthesized ones too:

```ts
import "@checkstack/test-utils-frontend/setup";
import { it } from "bun:test";
import { expectGateMatrix } from "@checkstack/test-utils-frontend";
import { secretsRoutes } from "@checkstack/secrets-common";
import secretsPlugin from "./index";

it("opens for whoever may create a secret", () => {
  const { home, homeSection, detail } = secretsRoutes.routes;
  expectGateMatrix({
    plugin: secretsPlugin,
    expected: {
      [home.id]: ["admin", "editor"],
      [homeSection.id]: ["admin", "editor"],
      [detail.id]: ["admin", "editor"],
    },
  });
});
```

## Old URLs

The settings shell follows these redirects for a name under a settings page that is not one of its sections, so `/settings/secrets/<name>` still opens the secret with its query and hash. An address that is neither a section nor an old address shows the "Page not found" page.

When a settings page replaces an older page, keep the old path working: list it in `routes.legacy`, `section.route.legacy` or the sub-route's `legacy`, or add a function redirect in `createFrontendPlugin({ redirects })` when the target depends on the query string (for example `/auth/settings?tab=roles` to `/settings/access/roles`). Export shared redirect arrays from the `*-common` package and add a row per path to `scripts/ia-redirect-table.test.ts`. Never put a function redirect on a canonical path; it would loop.

## Deep links and search

The settings search doubles as the page picker: focused with an empty query it lists every page the caller can open (`pageHits`), so there is no second picker on a narrow screen.

`resolveSettingsPath({ page, section?, subRoute?, field? })` builds a `/settings/...` path with an optional section and a `#field-<id>` anchor. Field ids also become the anchor the UI scrolls to. `searchSettings` ranks label matches above keywords, fields and descriptions, matches every word as a prefix and ignores case and diacritics. To derive fields from a zod config schema, use `settingsFieldsFromSchema({ schema })`, which reads each property's title.

## Pages reachable by one of several permissions

A page whose sections have different gates (Script packages: Packages on `script-packages.script-packages.manage`, Sandbox on `script-packages.script-sandbox.manage`) needs no special route work: the page route's gate is the union of its section gates, so either permission reaches it, and the sidebar entry shows for either. The settings shell then gates each section from the descriptor. Render the body of the section the shell activated (`useSettingsPage().activeSectionId`), or give a section its own `route` and `sectionLoads` entry as Script packages does for Sandbox.

## Breadcrumbs of a sub-route

The breadcrumb of a sub-route comes from the sub-route's placement, which the descriptor sets to the page route; call `useBreadcrumbLabel({ routeId, label })` to replace a static crumb label with a runtime name (the integration provider's display name).
