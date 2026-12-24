---
"@checkstack/ui": minor
"@checkstack/problems-frontend": minor
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/announcement-frontend": minor
"@checkstack/oncall-frontend": patch
"@checkstack/problems-common": patch
"@checkstack/problems-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/maintenance-common": patch
---

Problems, incidents, maintenance and announcements read the same way.

- The page of an incident and the page of a maintenance have one layout: summary, status updates, links, affected systems, and last who can manage it. The name stands once, and the page keeps its place while it loads or fails.
- A problem page has "Acknowledge" as its main button, says who handles it once, and a closed problem tells what happened. The list of problems has a search.
- Incidents are sorted by urgency, maintenance by what runs and what comes next. Lists name two affected systems and count the rest.
- The switch "Suppress notifications" is called "Hold back alerts". The editors mark each field that is missing, and their summary leaves the systems out until one is chosen.
- Announcements use the same words in the list and in the editor: "Shown in", "Who sees it", and "Showing now", "Scheduled", "Ended", "Off".
- A maintenance that is running shows the maintenance mark everywhere, also on public status pages. Lists show descriptions without Markdown signs, and a problem counts whole seconds.
- New in `@checkstack/ui`: `EventDetailLayout`, `MetaLine`, `systemsColumn`, `shortSystemNames`, and `invalid` with `ariaDescribedBy` on `MarkdownEditor`.
