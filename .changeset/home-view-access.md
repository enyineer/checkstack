---
"@checkstack/frontend-api": minor
"@checkstack/frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/dashboards-frontend": patch
---

Home no longer shows "Access denied" to anonymous visitors. A Home view can
declare an `accessRule`; Home only offers the views the visitor may see, so a
guest without the triage rule gets the dashboard. The dashboard's home menu
("Choose home dashboard…") is hidden from visitors who cannot read dashboards.
