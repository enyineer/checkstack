---
title: "Information architecture"
description: "The fixed IA tree every Checkstack page hangs off, the flat-noun URL scheme and the reserved mounts that keep it consistent."
---

Checkstack's information architecture (IA) is a small fixed tree of nodes defined in `@checkstack/common` (`core/common/src/ia.ts`). Every page a plugin registers declares where it sits in that tree, so the sidebar, breadcrumbs and redirects are derived from data instead of each plugin picking its own menu group. This page describes the tree and the URL rules; [Frontend routing](/checkstack/developer-guide/frontend/routing/) shows how to declare a route against it.

## The tree

Level-1 nodes are the places a user goes to do something. Each has a landing URL:

| Node (`IaNodes.*`) | Label | Landing | What lives there |
|--------------------|-------|---------|------------------|
| `home` | Home | `/` | The triage list and the user's pinned dashboards (`HomeSectionSlot` sections) |
| `systems` | Systems | `/systems` | The Systems table, the system page and its tabs, dependency map, groups, environments |
| `monitors` | Monitors | `/monitors` | Health checks, SLOs, anomalies |
| `problems` | Problems | `/problems` | Every problem the caller can read, and the page of one problem |
| `incidents` | Incidents | `/incidents` | Incidents, maintenance, status pages |
| `explore` | Explore | `/explore` | Dashboards; Logs, metrics and traces, and stream detail pages |
| `automations` | Automations | `/automations` | Automations, the assistant, its memory and skills |
| `settings` | Settings | `/settings` | Everything configured rather than operated |

Settings has four sections, chosen by audience:

| Node | Section | Audience |
|------|---------|----------|
| `settings.personal` | Personal | You (profile, API tokens, notifications, appearance, developer tools) |
| `settings.organization` | Organization | Managers (teams and access, sign-in, announcements, notification routing, secrets, integrations, GitOps, telemetry, wall links) |
| `settings.platform` | Platform | Admins (queue and cache, plugins, satellites, script packages, search statistics) |
| `settings` | Installation | Everyone (about this installation, with the updates and usage reports tabs for admins) |

Each settings page is also described by a settings descriptor that drives the settings navigation, search and agent tools; see [Settings descriptors](/checkstack/developer-guide/frontend/settings/).

`/monitors`, `/explore` and `/settings` are landing pages rendered by the app shell: they list the child pages the caller can open, with counts from `IaLandingStatSlot` (see [App shell](/checkstack/developer-guide/frontend/app-shell/)). `/settings/about` is the one page of the Installation group and hangs off `settings` directly; the account menu links to it too.

## URL rules

- **Flat nouns.** Top-level URLs are plural nouns a user would say: `/systems`, `/health-checks`, `/slos`, `/incidents`, `/status-pages`, `/automations`. Detail pages append an id (`/incidents/:incidentId`). A page belongs to the area of the thing it shows: a check's run history on one system is a health check page (`/health-checks/:configId/systems/:systemId`), so every run view stays under Monitors.
- **Settings under `/settings`.** Configuration pages live at `/settings/...` regardless of which plugin owns them (`/settings/secrets`, `/settings/integrations`, `/settings/plugins`).
- **The assistant** lives at `/assistant`.
- **Stream detail pages** live under Logs, metrics and traces (`/signals/logs/streams/:streamId`, `ia.parentRoute` is `telemetryRoutes.routes.signals`), while the stream lists that configure them are settings pages (`/settings/telemetry/log-streams`). A reader opens a stream, so its detail page is never placed under the settings list: that would show Settings > Organization > Telemetry to someone who cannot change it.
- **Public and sign-in pages** keep their own URLs (`/statuspage/view/...`, `/auth/login`) and are exempt from the IA.

## Reserved mounts

`RESERVED_MOUNT_NOUNS` (`core/common/src/ia.ts`) lists the flat nouns the platform reserves, as data: the foundation package names no plugin. A plugin bundled with Checkstack may mount at, or place pages under, one of these nouns (several plugins can share one: `incident` serves pages under `/systems`, and the stream plugins serve their detail pages under `/signals`). A plugin installed at runtime never does: the plugin registry rejects its routes when they sit under a reserved noun, including a plugin whose id equals one (a `systems` plugin cannot take `/systems`). The one exception is the routes synthesized from the plugin's own settings pages (`/settings` followed by the page id), whose page ids a runtime plugin must namespace as `<pluginId>` or `<pluginId>-*`.

```ts
export const RESERVED_MOUNT_NOUNS = ["/systems", "/health-checks", "/slos", "/incidents", "/settings" /* ... */] as const;
```

Which bundled plugin sits under which noun is pinned by the route baseline (`scripts/fixtures/route-baseline.json`), `check:ia` and the registry's duplicate-path check, so two plugins can never claim the same URL. `createRoutes` throws at definition time for a mount that is neither `/<pluginId>` nor a reserved noun.

## Placement rules

1. Every route declares `ia` (it is required by the type): a node parent, a parent route, or an exemption with a reason. A listed node placement names its Lucide `icon`.
2. A page users navigate to on its own gets `ia.parent`; detail, create and edit pages get `ia.parentRoute` (a local route key, or the route object of another plugin) so breadcrumbs and active state run through their list page.
3. Labels are sentence-case glossary names. The same thing has the same name in the sidebar, breadcrumbs and page title.
4. A feature has one listed entry. Management is a mode of the landing page, not a second entry.
5. Old URLs get a `legacy` entry (or a function redirect) when a path changes; never delete a path without a redirect.
6. A settings page sits in the section that matches who it is for: Personal for anything every signed-in user can open (including reference pages such as Developer tools), Organization for shared configuration managers change, Platform for instance infrastructure only admins change. Organization and Platform pages follow the rule "settings show only what you can change": a section's gate names the manage-level rule, the contract procedure that writes, or a team capability (never a read rule), so a read-only person never sees the page. A settings page declares no route spec: its descriptor (`defineSettingsPage({ group })`) produces the routes and places them under the node of its group, so the two cannot disagree.

```ts
// api-docs-common: the descriptor is the only declaration
defineSettingsPage({
  pluginId: "api-docs",
  id: "developer",
  group: "personal",
  label: "Developer tools",
  icon: "Code",
  /* sections ... */
});
```

## Translatable labels

Every label on a definition (a route's `ia.label`, a settings page and section, a tour chapter, an access resource, a registry entry) is a `Text`: a plain English string or a `MessageRef`. A plain string needs nothing else. Declare messages once per plugin with `defineMessages`, which qualifies every key with the plugin id:

```ts
// incident-common/src/messages.ts
import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

export const incidentMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    incidents: "Incidents", // key: incident.incidents
    incident: "Incident",
  },
});
```

```ts
// incident-common/src/routes.ts
ia: { parent: IaNodes.incidents, icon: "TriangleExclamationPoint", label: incidentMessages.incidents },
```

The host resolves a `Text` with the English default in 1.0, so a translation provider can be added later without changing any type. Read a label with `useText()` from `@checkstack/frontend-api` in components and with `resolveText()` from `@checkstack/common` in pure code and backends. Never print a `Text` directly or interpolate it into a template string. `bun run check:ia` checks the English default of a `MessageRef` for sentence case like any other label. Persisted values (route ids, rule ids, capability ids) never come from a label.

The user-facing names are collected in the [Glossary](/checkstack/user-guide/reference/glossary/), and the old-to-new URL map users see is [Navigation changes](/checkstack/user-guide/reference/navigation-changes/). When you add a `legacy` entry, add the row to `scripts/ia-redirect-table.test.ts` and, for a user-visible page, to that map. Pages read the shared environment and time range through [Global scope](/checkstack/developer-guide/frontend/global-scope/).

The breadcrumb follows `ia`, the sidebar follows the address: everything under `/settings` shows the settings sidebar. Both must name the same area, so a route placed below a settings page has an address under `/settings`, and no other route has one.

`bun run check:ia` audits all of this on every PR.
