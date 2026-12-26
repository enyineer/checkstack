---
"@checkstack/incident-backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/integration-jira-backend": minor
---

Build the automation templates on outcome triggers with targets instead of raw events plus filter expressions.

- "Open an incident when a system stays down" and "... flaps", "AI severity escalation" and the two Jira health flows use "System becomes unhealthy" (degraded included) or "System recovers" over a `REPLACE_GROUP` target, with `for:` / `window:` per system. The maintenance check stays per system (`!health.system.in_maintenance`).
- "Re-check a system when its maintenance ends or its incident is resolved" uses "Maintenance ends" and "Incident resolved", so editing a window no longer re-runs the check.
- "Record the last incident on systems" uses "Incident opened" (minimum severity minor) over a group target.
- "Put a dependent system into maintenance with its upstream" uses "Maintenance starts" on the upstream system.
- "Warn me when an SLO's error budget runs low" uses "Error budget drops below 25%" and warns once when the budget crosses the threshold, instead of a daily 09:00 check.
