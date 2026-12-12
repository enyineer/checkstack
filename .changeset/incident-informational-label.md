---
"@checkstack/incident-common": minor
"@checkstack/incident-frontend": minor
"@checkstack/incident-backend": minor
"@checkstack/status-page-common": minor
"@checkstack/status-page-frontend": minor
---

A `minor` incident severity is now presented as "Informational" everywhere it is shown (incident list and detail, system badge and signals, Home and wall cards, the public status page, AI proposal summaries). It carries no status colour. The stored and API value stays `minor`, so automations, GitOps configs and integrations are unaffected; the label comes from the new `incidentSeverityLabel` mapper in `@checkstack/incident-common`. The public incident DTO gains an optional `severityLabel`.

Upgrade notes (not a breaking change to any package API):
- Display text only: anything that matched the visible word "Minor" or the signal label "Incident" for a minor incident must now match "Informational" / "Informational incident". The stored and API value stays `minor`.
