---
"@checkstack/frontend": minor
"@checkstack/frontend-api": minor
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/slo-frontend": minor
"@checkstack/ai-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/infrastructure-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-frontend": patch
---

Reorganize the sidebar by task and give each feature a single entry.

- The sidebar sections are now **Monitoring** (Catalog, Health Checks, SLOs, Dependency Map), **Response** (Incidents, Maintenances, Status pages, Announcements), **Telemetry** (Log / Metric / Trace Streams, Sources), **Automation & AI**, **Settings**, **Platform** (now including Satellites) and **Developer** (now including API Documentation and the Kind Registry). The separate Documentation section is gone; the external **Docs** link sits at the bottom of the sidebar.
- **Incidents** and **Maintenances** each have ONE entry instead of a "view" and a "Manage ..." entry. The page shows the management table to users who can manage (globally or via a team grant) and the read-only overview to everyone else. **SLOs** has one entry (the dashboard), whose "Manage SLOs" link is now shown only to users who can manage SLOs. The `/incident/config`, `/maintenance/config` and `/slo/config` URLs keep working.
- Exactly one sidebar entry is highlighted: the longest nav path matching the URL, so a feature's entry stays active on its sub-pages.
- **Platform** and **Developer** start collapsed; the section containing the current page expands automatically, and an explicit expand/collapse is remembered per browser (new storage key, so earlier collapse choices reset once).
- `@checkstack/frontend-api` exports `NavGroups`, `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT`. **BREAKING CHANGE (sidebar grouping):** the old section names "Workspace", "Reliability", "Automation" and "Documentation" are no longer canonical; a third-party plugin still using them renders in its own section after the built-in ones. Switch `nav.group` to a `NavGroups` constant.
