---
"@checkstack/announcement-frontend": patch
---

Porcelain sweep: the Announcements settings page now uses a `SettingsSection` with flat stat tiles (`KpiValue` plus a `StatusBadge` per lifecycle bucket: active up, inactive paused, scheduled and expired neutral). Severity renders everywhere (table, banner, dashboard cards, status-page widget) through `announcementSeverityToKind`: critical down, warning degraded, info neutral. Gradients, shadows, accent stripes and pills are gone; the banner is an opaque card strip with the severity icon in its status colour. `statusToTone` / `severityToTone` are replaced by `statusToKind` and the common mapper.
