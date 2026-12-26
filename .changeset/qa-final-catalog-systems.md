---
"@checkstack/catalog-frontend": minor
"@checkstack/catalog-common": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/slo-frontend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/oncall-frontend": minor
"@checkstack/auth-frontend": minor
"@checkstack/gitops-frontend": minor
---

Systems pages final QA pass. On a phone the Systems table becomes one card per system (status, name, groups, team, signals, follow and preview). The Configure list leads its Health column with the resolved status word, and the Systems table no longer repeats the status among its signals (`SystemStateBadgesSlot` gains an optional `statusShown` context flag). Hub cards use readable names, "View all" and "30d". Check rows say "Last run ... ago" and show their figures on a phone. The Backstage import banner names the imported entity. Maintenance rows show the start time once, and "Schedule maintenance" sits on the heading row. On-call and maintenance times use the viewer's own clock style, so one page no longer mixes 12-hour and 24-hour times. The team access add button matches the select height, group order arrows are larger tap targets on a phone, "Platform user" is "User", and status page components read "published" or "draft".
