---
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/frontend": minor
"@checkstack/ui": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/tips-frontend": patch
---

Dashboards get freely sized widgets and layout elements.

- Widgets keep the size you give them. `WidgetPanelOptionsSchema` adds `height` (`auto` fits the content, `fixed` keeps the resized height and scrolls inside); resizing a widget's height in edit mode switches it to `fixed`, and a **Fit / Fixed** toggle in its edit header switches back. Widgets can be resized down to 4 of 24 columns.
- New built-in **Section header** (`dashboards.section`) and **Divider** (`dashboards.divider`) panels, added from a single **Add** menu (Panel, Widget, Section header, Divider).
- `DashboardVisualizationMetadata` adds optional `minSize` and `chrome: "card" | "none"`; chromeless visualizations render straight onto the dashboard. `VisualizationProps` adds optional `title` and `description`.
- The shared Tailwind preset (`@checkstack/frontend`) now includes `@tailwindcss/container-queries`, so components can lay out for their container (`@container`, `@md:...`).
- The start-page widgets (system health, recent activity, welcome tip, announcements, upcoming maintenance) adapt to their widget's width, from full page to a sixth. `SectionHeader` wraps its actions under the title instead of squeezing it, and `TerminalFeed` truncates its title and tightens its text in narrow containers.
