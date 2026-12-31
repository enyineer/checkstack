---
"@checkstack/logstream-common": patch
"@checkstack/metricstream-common": patch
"@checkstack/tracestream-common": patch
"@checkstack/common": patch
"@checkstack/frontend-api": minor
---

Stop showing Settings > Organization > Telemetry to readers. The log, metric and trace stream detail pages (read-gated, opened from the Signals explorer) were placed under the stream lists in Settings > Organization > Telemetry, so a Viewer or a team member with read access got that settings trail in the breadcrumbs, sidebar highlight and command palette. They now sit under Explore > Signals; URLs and route ids are unchanged.

The "settings show only what you can change" guard (`bun run check:manage-capabilities`) now also audits every route placed under an Organization or Platform settings page (`auditSettingsTreeRoutes`) and every settings sub-route with its own gate, and judges a gate by its structure (`auditChangeLevelGate`): every alternative of an `any` must be change-level, and an `all` is change-level when one clause is.
