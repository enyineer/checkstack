---
"@checkstack/healthcheck-backend": minor
---

A failing health check now reports a problem story: a headline naming the check and what broke ("4 of 5 items in Centrifugo & scrape targets stopped receiving samples"), findings grouped by failing rule with one named item per collector entry (healthy entries show as ok), facts with human field names and units, and links to the check and the stored run. Ids are stable across runs.
