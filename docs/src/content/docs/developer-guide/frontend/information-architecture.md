---
title: "Information architecture"
description: "The fixed IA tree every Checkstack page hangs off, the flat-noun URL scheme and the reserved mounts that keep it consistent."
---

Checkstack's information architecture (IA) is a small fixed tree of nodes defined in `@checkstack/common` (`core/common/src/ia.ts`). Every page a plugin registers declares where it sits in that tree, so the sidebar, breadcrumbs and redirects are derived from data instead of each plugin picking its own menu group. This page describes the tree and the URL rules; [Frontend routing](/checkstack/developer-guide/frontend/routing/) shows how to declare a route against it.

## The tree

Level-1 nodes are the places a user goes to do something. Each has a landing URL:

| Node (`IaNodes.*`) | Label | Landing | What lives there |
|--------------------|-------|---------|------------------|
| `home` | Home | `/` | The dashboard |
| `systems` | Systems | `/systems` | The catalog, system detail, dependency map |
| `monitors` | Monitors | `/monitors` | Health checks, SLOs |
| `incidents` | Incidents | `/incidents` | Incidents, maintenance, status pages |
| `explore` | Explore | `/explore` | Dashboards (signal exploration later) |
| `automations` | Automations | `/automations` | Automations, the assistant, its memory and skills |
| `settings` | Settings | `/settings` | Everything configured rather than operated |

Settings has three sections, chosen by audience:

| Node | Section | Audience |
|------|---------|----------|
| `settings.personal` | Personal | You (profile, API tokens, notifications, appearance) |
| `settings.organization` | Organization | Managers (teams and access, sign-in, announcements, secrets, integrations, GitOps, notification routing, telemetry) |
| `settings.platform` | Platform | Admins (queue and cache, plugins, satellites, script packages, developer tools, about) |

Each settings page is also described by a settings descriptor that drives the settings navigation, search and agent tools; see [Settings descriptors](/checkstack/developer-guide/frontend/settings/).

> [!NOTE]
> `/monitors` and `/explore` exist as IA nodes so pages can be placed under them; their landing pages arrive with the new app shell.

## URL rules

- **Flat nouns.** Top-level URLs are plural nouns a user would say: `/systems`, `/health-checks`, `/slos`, `/incidents`, `/status-pages`, `/automations`. Detail pages append an id (`/incidents/:incidentId`), and per-system views nest under the system (`/systems/:systemId/health-checks/:configurationId`).
- **Settings under `/settings/<page>`.** Configuration pages live at `/settings/<page>` regardless of which plugin owns them (`/settings/secrets`, `/settings/integrations`, `/settings/plugins`).
- **The assistant** lives at `/assistant`.
- **Public and sign-in pages** keep their own URLs (`/statuspage/view/...`, `/auth/login`) and are exempt from the IA.

## Reserved mounts

`RESERVED_MOUNTS` maps each reserved noun to the core plugins allowed to mount routes under it. The first plugin listed owns the noun; the others contribute nested pages (for example `incident` serves `/systems/:systemId/incidents`).

```ts
export const RESERVED_MOUNTS: Readonly<Record<string, readonly string[]>> = {
  "/systems": ["catalog", "dependency", "healthcheck", "incident", "maintenance"],
  "/health-checks": ["healthcheck"],
  "/slos": ["slo"],
  "/incidents": ["incident"],
  "/settings": ["about", "announcement", "api-docs", "auth", /* ... */],
  // ...
};
```

Any plugin not listed for a noun may only mount at its default `/<pluginId>`. `createRoutes` throws at definition time when a plugin mounts where it may not, and the plugin registry throws on duplicate paths, so two plugins can never claim the same URL.

## Placement rules

These rules are also in `.claude/rules/ia-placement.md`:

1. Every route declares `ia`: a node parent, a parent route, or an exemption with a reason.
2. A page users navigate to on its own gets `ia.parent`; detail, create and edit pages get `ia.parentRoute` so breadcrumbs and active state run through their list page.
3. Labels are sentence-case glossary names. The same thing has the same name in the sidebar, breadcrumbs and page title.
4. A feature has one listed entry. Management is a mode of the landing page, not a second entry.
5. Old URLs get a `legacy` entry (or a function redirect) when a path changes; never delete a path without a redirect.

`bun run check:ia` audits all of this on every PR.
