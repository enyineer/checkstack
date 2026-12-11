---
"@checkstack/incident-backend": minor
---

The `incident.create` automation action accepts `fromProblemIds` (up to 20 problem ids, templates allowed) and links them exactly like `createIncident({ fromProblemIds })`: the automation's service account (`runAs`) must read every problem before the incident is written, the problems are linked and named in one internal update, and the public title and messages stay system-level. A reused open incident (`dedupe_open_for_system`) gets the problems linked instead. The step's dry run reports a problem the service account cannot read and how many problems it would link.
