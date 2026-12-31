---
"@checkstack/ui": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-frontend": patch
---

Pages no longer contradict themselves in a few places.

- "Check an event" says that the last event started the automation when it did. Before, it could say that "Incident opened" did not match an incident that had just started a run.
- A check that has not run yet shows "No data" on the Overview of a system, not "Up".
- The settings of a health check on one system name the anomaly switch by what it does: "Watch this system for anomalies".
- Section headings in that panel have the same size as the ones around them.
- The settings of the "AI analysis" step have plain names: "AI connection", "Model", "Skill" and "Rounds at most".
- A check that runs once a day says "about 1 run a day".
