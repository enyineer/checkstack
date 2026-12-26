---
"@checkstack/notification-common": minor
"@checkstack/notification-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/frontend-api": minor
---

The breadcrumb and the sidebar always name the same area. Team channel pages live under `/settings/team-channels/...` and show the settings sidebar with "Teams and access" marked; the notification inbox is a main page, so its breadcrumb no longer starts with "Settings". The old addresses, including links in notifications that were already sent, forward to the new ones.

`auditIaPlacement` (and `bun run check:ia`) reports the new gap `sidebar-area-mismatch` for a page whose place in the navigation and whose address belong to different areas.
