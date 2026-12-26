---
"@checkstack/triage-frontend": minor
"@checkstack/triage-common": patch
"@checkstack/triage-backend-api": patch
"@checkstack/problems-common": minor
"@checkstack/problems-frontend": minor
"@checkstack/navigation-common": patch
"@checkstack/navigation-frontend": patch
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/maintenance-backend": minor
---

Pre-release QA fixes for Home, Problems, navigation, incidents and maintenance.

- Home: a scope with nothing watched no longer says "No problems found"; "For you" maintenance rows drop the redundant prefix and use compact durations ("in 2h"); "+N more tasks" expands; the in-page "Updated" line (the top bar already says it) is gone; phone cards put the chevron on the title line so the action spans the card; Unacknowledge and Unsnooze match the other secondary buttons.
- Problems: the open state is colored by severity (a warning reads amber, info neutral); one severity scale (Critical, Warning, Info); responder buttons share a row; the empty list points to Monitors; every problem kind must name one primary next step (guard); retention is a duration field ("Keep closed problems for") with one description.
- Sidebar Recent and Starred rows always reserve the status glyph slot so labels line up.
- Incidents and maintenance: select-all lives in the table header, the bulk bar only shows with a selection, "Show resolved/completed" is kept in the URL, system names use the body font, confirmations name the item, a scheduled window no longer offers "Complete" in the list, detail pages share padding and label-above-value layout, "Hotlinks" is "Links", "Back to <system>" names the system, the maintenance "When" fields align, the incident suppress setting is a toggle, and the maintenance summary no longer quotes a placeholder title.
- Maintenance: "started/completed automatically" entries are stamped with the window's start and end instead of the scheduler's processing time.
- Findability settings use plain labels ("Count how people find pages", "Keep search words").
- Guard: product copy of these packages is American English.
