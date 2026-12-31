---
"@checkstack/triage-frontend": minor
"@checkstack/triage-common": patch
"@checkstack/problems-frontend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": patch
"@checkstack/dependency-frontend": minor
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": minor
"@checkstack/incident-backend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/maintenance-common": patch
"@checkstack/maintenance-backend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/status-page-common": patch
"@checkstack/status-page-backend": minor
"@checkstack/status-page-backend-api": minor
"@checkstack/dashboards-frontend": minor
---

QA fixes for the core surfaces.

- A system whose status is unknown or whose issue verdict is Down no longer shows as Up: the dependency map, its minimap and the sidebar health decorator resolve status through the one shared status model, and unmeasured reads "No data". Impact badges are neutral text ("Impact: Minor"), not health glyphs.
- Closed problems read as history ("Was failing", "Nobody took it", no "Assign to me" or responder picker). The Open/Closed/All filter of the problems list is kept in the URL.
- A system's team line no longer says "No team looks after this system" when the caller is not allowed to read teams.
- Grouped Systems view, problem rows and Home incident lines keep their names readable on a phone; the Home table falls back to cards when its container is narrow.
- A resolved incident's duration is fixed at its resolve time.
- The query explorer asks to pick a system (neutral state) instead of opening in an error.
- Status page widgets resolve a public label per system through the new optional `WidgetResolveContext.publicSystemLabels` and widget `publicSystemLabels` hook, so the public incident and maintenance widgets stop showing internal names where a label is set.
- A deleted system in an automation step now reports a plain message instead of its id.
- Copy: "Report incident", "Canceled", "color", "Address", "Pin to home", shorter wall link and shortcut texts.
