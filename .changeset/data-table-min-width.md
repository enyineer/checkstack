---
"@checkstack/ui": minor
"@checkstack/automation-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/announcement-frontend": patch
---

Data tables no longer squeeze their columns on narrow screens. A `DataTable` column declares its width as data (`width: "14rem"`) instead of a `w-*` class, and the table derives a minimum width from it: declared widths plus at least 12rem for every flexible column. Below that width the table scrolls sideways. This covers fixed-layout tables and tables with a truncating column, which could otherwise collapse a column to one word per line or to nothing. On the automations list, the Triggers, Mode and Updated columns now show from `md` up.
