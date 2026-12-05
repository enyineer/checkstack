---
"@checkstack/frontend-api": minor
"@checkstack/frontend": minor
"@checkstack/dashboard-frontend": minor
"@checkstack/announcement-frontend": minor
"@checkstack/maintenance-frontend": minor
---

The start page can now be replaced by a plugin and its sections reused as dashboard widgets. `@checkstack/frontend-api` adds `HomePageSlot` (the first filler renders `/`; without one the `DashboardSlot` sections render as before) and extends `DashboardSlot` metadata to `DashboardSectionMetadata` with optional `title`, `description`, `icon` and `defaultSize`, which label a section in the dashboards widget picker. The welcome, system health, recent activity, announcements and upcoming maintenance sections now describe themselves this way.
