---
"@checkstack/frontend-api": major
"@checkstack/triage-common": major
"@checkstack/incident-frontend": major
"@checkstack/triage-frontend": minor
"@checkstack/triage-backend": minor
"@checkstack/ui": minor
"@checkstack/frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/catalog-backend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/incident-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/slo-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/navigation-frontend": patch
"@checkstack/command-frontend": patch
"@checkstack/triage-backend-api": patch
---

Home is one list of what needs attention: an incident has one row, a system has a row when it has a problem of its own, worst first. What somebody is handling sits in the closed group "Being handled". The bar above says it in one sentence ("1 critical incident, 2 systems down"), and a critical incident outside your scope is listed too. Before the first system exists, one welcome card says how to start. "Snooze" is now "Remind me later". SLOs show the downtime that is left, on two lines on a phone.

Changing the scope or a failed refresh no longer throws away what was opened below the list or loads everything again. A failed read says "Couldn't check, trying again".

Wall screens grow with the width of the screen, show dashes instead of zeros until the first answer, and offer nothing to click. The list of wall links shows the name of the dashboard instead of its id, and a new link is shown once in the shared dialog.

`DataTable` measures again when other rows are shown, so one long name no longer keeps a list narrow. New: `ShowMoreRow` and `PageLayout flushBottom` in `@checkstack/ui`, `useWallZoomStyle` and `wallZoom` in `@checkstack/frontend-api`, `TriageNoSystemsSlot` in `@checkstack/triage-common`, and `spanningIssues` in the answer of `triage.getIssues`.

BREAKING CHANGES:

- The slot `HomeAttentionInsertSlot` (`core.home.attention-insert`) was removed. Contribute an issue through `triageIssueSourceExtensionPoint`, so it appears in the one list.
- The metadata of a `WallLinkViewSlot` filler needs `TargetName`, a component that shows the name of a stored target. `onChange` of `TargetPicker` takes only `{ id }`.
- `outsideScope` of `triage.getIssues` no longer counts systems whose only problems are listed in `spanningIssues`.
