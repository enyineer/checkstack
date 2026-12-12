---
"@checkstack/healthcheck-backend": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/integration-jira-backend": minor
---

Automation templates now come from the plugin that owns them. Each template does something Checkstack does not do on its own. Templates that only notified about a health change, an incident, maintenance, a satellite or the SLO digest are gone, because notification subscriptions already cover them. The removed template "Page on-call on sustained degradation" (legacy id `automation.page-oncall-sustained-degradation`) no longer resolves.

- Health checks: "Re-check a system when its maintenance ends or its incident is resolved" runs the chosen health check once right away, so the status reflects the fix without waiting for the next scheduled run. "AI severity escalation" has moved here from automation-backend.
- Incidents:
  - "Open an incident when a system stays down" opens an incident after 10 minutes and resolves it after 10 healthy minutes, with one incident per system.
  - "Open an incident when a system flaps" opens one incident per system after 3 unhealthy transitions within an hour.
  - "AI summarize new incident and notify responder" has moved here from automation-backend. Its prompt now has the agent look up the incident's title and description, because the trigger payload does not carry them.
- Maintenance: "Put a dependent system into maintenance with its upstream" mirrors a running window onto a dependent system, with its alerts silenced. The extra window ends with the upstream window, or early if the upstream window is completed or cancelled early.
- Catalog: "Record the last incident on each affected system" writes the time, id and severity of a new incident into the metadata of each affected system.
- SLOs: "Warn me when an SLO's error budget runs low" runs a daily check and warns when less than 25% of the budget is left. No subscription alerts on a single objective's budget.
- Jira: "AI triage and file Jira bug" and "Close Jira ticket on recovery" have moved here from automation-backend and join "Mirror Jira issues as incidents".
