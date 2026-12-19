---
"@checkstack/frontend-api": minor
"@checkstack/frontend": minor
"@checkstack/navigation-frontend": minor
"@checkstack/navigation-backend": minor
"@checkstack/command-frontend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/ai-frontend": minor
"@checkstack/backend-api": minor
"@checkstack/catalog-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/automation-frontend": patch
---

App shell follow-ups.

- Starred rows can be reordered by dragging a handle or by keyboard (Space, arrow keys, Space); rows jump instead of sliding under reduced motion.
- Starred and Recent systems show a status glyph (health-check plugin, `NavItemDecoratorSlot`). (Not breaking, new in 1.0: `NavItemDecoratorContext` gained a required `siblingIds` field; one shared bulk read serves every row.)
- The command palette lists Recent first when the query is empty (new `PaletteResultsSlot`, filled by the navigation plugin).
- The right panel opens as a sheet on narrow screens, and a panel can declare `accessRule` in its `ShellRightPanelSlot` metadata; the Assistant toggle, shortcut and panel now appear only for users who may use the assistant.
- `listStarred` and `listRecent` only return resources the caller can still read (read access is checked per resource type through the new `ResourceResolver.readAccessRuleId`). (Not breaking, the navigation plugin is new in 1.0: resource items whose type has no registered resolver, or whose resolver sets no `readAccessRuleId`, are no longer returned. Catalog systems, dashboards, incidents and maintenances set it.)
- Removed duplicated "Back to ..." / "All ..." links that repeated the breadcrumb on the log, metric and trace stream detail pages, provider connections, automation edit and run detail.
