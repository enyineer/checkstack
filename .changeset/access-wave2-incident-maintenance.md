---
"@checkstack/incident-common": minor
"@checkstack/incident-backend": minor
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-backend": minor
"@checkstack/maintenance-frontend": minor
---

Add operate rules and capabilities for incidents and maintenance. Responders
(`incident.incident.operate`, `maintenance.maintenance.operate`) can declare and
resolve incidents, post and edit their own updates and manage links, and close
maintenances, without being able to schedule, edit or delete. Internal updates
are readable with the new `incident-internal.read` / `maintenance-internal.read`
rules (or manage). Capabilities: View, View internal updates, Respond, Manage.
