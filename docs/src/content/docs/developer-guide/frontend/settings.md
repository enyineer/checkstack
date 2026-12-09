---
title: "Settings descriptors"
description: "How a plugin contributes a settings page or section once, for the Settings UI, the command palette and the findSettings agent tool."
---

Settings live under `/settings` in three groups: Personal (every signed-in user), Organization (admins and team managers) and Platform (instance operators). A plugin describes its settings page ONCE as data in its `*-common` package. The same descriptor drives the Settings navigation, the command palette's "Settings" results, the `command.findSettings` agent tool and the RLAC audit in `bun run check:manage-capabilities`.

## Define a page

Put the descriptor in `<plugin>-common/src/settings.ts` and export it:

```ts
import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { secretsAccess, secretsResourceTypes } from "./access";

export const secretsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "secrets", // served at /settings/secrets
  group: "organization",
  label: "Secrets",
  description: "One list for health checks, automations, integrations and GitOps.",
  iconName: "KeyRound",
  keywords: ["vault", "credentials", "rotate"],
  order: 3,
  sections: [
    {
      id: "list", // deep link /settings/secrets/list
      label: "Secrets",
      // Change-level: the manage rule, or a team owner/editor/creator grant.
      gate: {
        accessRule: secretsAccess.secret.manage,
        manageCapability: { objectType: secretsResourceTypes.secret },
      },
      fields: [{ id: "rotate-every-days", label: "Rotate every (days)" }],
      aiTools: ["secrets.listSecrets", "secrets.updateSecretPolicy"],
    },
  ],
});
```

`defineSettingsPage` validates at module load: kebab-case ids, unique section and field ids, at least one gate clause per section, no sub-route that collides with a section id, and `aiTools` in `<pluginId>.<procedure>` form. The form is only a shape check: `bun run check:ai-surface` also builds the real AI tool set and fails when an `aiTools` name does not resolve to a registered tool or alias (a typo, a renamed procedure, or a procedure marked `ai.exclude`).

Another plugin can add a section to an existing page with `defineSettingsSection({ pageId, pluginId, section })`.

## Gates

A section is visible when ANY clause of its gate passes (`evaluateSettingsGate`):

| Clause | Visible when |
| --- | --- |
| `procedure` | The caller may call this contract procedure (derived from its `access` and `instanceAccess`, the preferred form) |
| `accessRule` / `anyAccessRule` | The caller holds the global rule |
| `manageCapability` | The caller can create or manage the type through a team grant |
| `requiresAuth` | Any signed-in user (personal pages) |
| `inAnyTeam` | The caller is a member of at least one team (read-only: Personal pages only) |
| `managesAnyTeam` | The caller manages at least one team (a team manager can change their team's members) |
| `anonymous` | Everyone |

A page is visible when at least one of its sections is. The backend still authorizes every call; the gate only decides what is shown.

## Settings show only what you can change

An Organization or Platform page appears (settings menu, settings search, the command palette, `command.findSettings`, the sidebar entry and the route guard) only when the caller can CHANGE something on it. So a section gate never names a read-level rule:

- Gate on the manage-level `accessRule` (or `operate` when the operate action is itself a change, such as triggering a GitOps sync), or on the contract `procedure` that WRITES (for example `authContract.updateCustomRole`, not `getRoles`).
- For a team-scopable type add `manageCapability`, so a team owner, editor or creator with no global rule still sees the page. Never drop team-scoped access when you tighten a gate.
- A section a person can only read is hidden. A page with no changeable section is hidden, and its route renders the standard "Access denied" state when opened by URL, with one line saying who can change it. That line is derived from the gate by `describeWhoCanChange({ gates })` (and `describeWhoCanChangeRoute` for a route guard): the rule's level and resource noun ("Only people who can manage secrets can change this."), plus "or the team that owns it" when a team capability or team-scoped procedure also admits someone. Never write it per page.
- Read access stays where the data is used: do NOT narrow a read rule or procedure (secret pickers, integration pickers and sync status keep working). Only the settings surfaces change.
- A plain team member cannot change a team, so there is no `inAnyTeam` gate on an Organization page. Teams and access uses `managesAnyTeam`, and Profile shows a read-only "Your teams" section for members.

`bun run check:manage-capabilities` runs `auditSettingsChangeGates` over every descriptor and contributed section and fails on a read-level rule, a read-level or open procedure, `inAnyTeam`, `requiresAuth` or `anonymous` on an Organization or Platform page. `scripts/settings-visibility.test.ts` evaluates the real descriptors for a global manager, a team-scoped manager, a read-only Viewer, a plain member and an anonymous caller.

> [!IMPORTANT]
> A section gated on a `manage` rule of a team-scopable type MUST also declare a `procedure` gate or a matching `manageCapability`, or team-scoped managers never see it. `bun run check:manage-capabilities` audits every exported descriptor (`auditSettingsCapabilities`) and fails CI on a missing or mismatched capability.

## Register it

Register the page from the plugin's backend so the palette and agents can find it:

```ts
import { registerSearchProvider } from "@checkstack/command-backend";

registerSearchProvider({
  pluginMetadata,
  settings: { pages: [secretsSettingsPage] },
});
```

The command registry resolves pages per caller: `command.search` appends `type: "setting"` results (category "Settings", subtitle = breadcrumb, route = deep link) and `command.findSettings` returns the visible pages, sections, deep links and `aiTools`, so an agent can answer "where do I change X" and then call the right tool.

A host-owned core feature without a backend plugin (api-docs, the plugin manager) cannot call `registerSearchProvider`. `command-backend` registers those descriptors itself in `host-settings.ts`; add yours there only when the page truly has no backend.

## Render it in the frontend

Register the same descriptor on the frontend plugin and give the page a route under the `/settings` mount. Pick a section layout: `tabs` (one section at a time, each with its own URL) or `stack` (all visible sections on one scrolling page).

```ts
import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  gitopsLegacyRedirects,
  gitopsRoutes,
  gitopsSettingsPage,
  gitopsKindRegistrySection,
} from "@checkstack/gitops-common";

const loadPage = () =>
  import("./pages/GitOpsPage").then((m) => ({ default: m.GitOpsPage }));

export const gitopsPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    { route: gitopsRoutes.routes.home, load: loadPage, nav: { icon: GitBranch } },
    // `/settings/gitops/:section` renders the same page with that tab active.
    { route: gitopsRoutes.routes.section, load: loadPage },
  ],
  redirects: [...gitopsLegacyRedirects],
  settings: {
    pages: [{ descriptor: gitopsSettingsPage, sectionLayout: "tabs" }],
    sections: [{ contribution: gitopsKindRegistrySection }],
  },
});
```

Inside the page, wrap the content in `SettingsPageLayout` (it renders the title, description and section tabs from the descriptor) and render each section only when the shell shows it:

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

A list page that shows the same create action in its header and in its empty state passes `emptyStateOwnsActions` while the list is empty. The layout then hides the header actions, so "Create satellite" appears once; they return as soon as the list has a row:

```tsx
<SettingsPageLayout
  title="Satellites"
  actions={createAction}
  emptyStateOwnsActions={!isLoading && !isError && satellites.length === 0}
>
  {satellites.length === 0 ? <EmptyState actions={createAction} /> : <DataTable />}
</SettingsPageLayout>
```

`useSettingsPage()` returns the resolved view (visible sections, the active section and each section's `href`) when a page needs more than a yes/no per section.

A page may own sub-routes below its path that are not sections, such as `/settings/plugins/install` or `/settings/integrations/<provider>`. On a sub-route the view's `subRoute` flag is set, and `SettingsPageLayout` shows the `title` and `description` you pass instead of the page's, so the sub-page does not read as its parent:

```tsx
<SettingsPageLayout title="Install plugin" description="From npm or a tarball.">
  {/* ... */}
</SettingsPageLayout>
```

## Contribute a section to another page

A contributed section is addressed by the target page id, so the contributor never imports the page owner. Two shapes:

- **With `load`**: the frontend registration carries a lazy component, and the host page renders it through `<SettingsContributedSections pageId="..." />`. Example: the cache plugin's Cache section on Queue and cache, and the Tips section on Appearance.
- **Without `load`**: the section owns its own route at `/settings/...` (page, then section). The section's page component uses `SettingsPageLayout` with the host page's title, so the tabs stay the same. Example: the stream lists on Telemetry and the kind registry on Developer tools.

Register the contribution on the backend too (`registerSearchProvider({ settings: { sections: [...] } })`). The registry drops a section whose page is not registered.

## Old URLs

When a settings page replaces an older page, keep the old path working: list it in the route's `legacy` array, or add a function redirect in `createFrontendPlugin({ redirects })` when the target depends on the query string (for example `/auth/settings?tab=roles` to `/settings/access/roles`). Export shared redirect arrays from the `*-common` package and add a row per path to `scripts/ia-redirect-table.test.ts`. Never put a function redirect on a canonical path; it would loop.

## Deep links and search

`resolveSettingsPath({ page, section?, subRoute?, field? })` builds a `/settings/...` path with an optional section and a `#field-<id>` anchor. Field ids also become the anchor the UI scrolls to. `searchSettings` ranks label matches above keywords, fields and descriptions, matches every word as a prefix and ignores case and diacritics. To derive fields from a zod config schema, use `settingsFieldsFromSchema({ schema })`, which reads each property's title.

## Pages reachable by one of several permissions

A page whose sections have different gates (Script packages: Packages on `script-packages.manage`, Sandbox on `script-sandbox.manage`) must not put an `accessRule` on its route. The route guard takes one rule, so it would lock out a caller who may only see another section. Leave the rule off, let the settings shell gate each section from the descriptor, and render the body of the section the shell activated (`useSettingsPage().activeSectionId`). Give the sidebar entry an `isVisible` that accepts either permission.

```ts
{
  route: scriptPackagesRoutes.routes.settings,
  load: loadLandingPage, // renders the active section's body
  nav: {
    icon: Package,
    isVisible: ({ accessRules }) =>
      isAccessRuleSatisfied(accessRules, scriptPackagesAccess.manage) ||
      isAccessRuleSatisfied(accessRules, scriptSandboxAccess.manage),
  },
},
```

## Sub-route titles and breadcrumbs

A sub-route of a settings page (`/settings/plugins/install`, `/settings/integrations/:providerId`) is its own page: `SettingsPageLayout` shows the sub-route's own `title` and `description`, not the parent's. The breadcrumb comes from the route's `ia.parentRoute`; call `useBreadcrumbLabel({ routeId, label })` to replace a static crumb label with a runtime name (the integration provider's display name).

