---
"@checkstack/incident-frontend": minor
"@checkstack/incident-common": minor
"@checkstack/incident-backend": patch
"@checkstack/ai-backend": patch
---

Incidents are now reported and edited on a full-page editor instead of a dialog.

- New routes `incidentRoutes.routes.create` (`/incidents/new`, under the Incidents list) and `incidentRoutes.routes.edit` (`/incidents/:incidentId/edit`, under the incident, so the breadcrumbs read Incidents > incident > Edit). The create route is gated on `createIncident`, the edit route on `updateIncident`.
- The editor groups the fields by what a responder decides first: What happened (title, severity, description), Affected systems (systems and their health while the incident is open), Notifications (suppression) and Ownership (create only). Severity and the health override are now segmented choices with a live explanation, sections collapse to a one-line summary, and one sticky save bar lists what blocks the save and jumps to it (Ctrl/Cmd+S saves).
- Every entry point navigates to the editor: "Report incident" on the list (pre-selecting the list's system filter), the row's Edit action, a new Edit button on the incident page, "Declare incident" on a system, "Open incident" on a problem (title, severity, system and the linked problem travel as `?system=`, `?title=`, `?severity=`, `?problem=`), and the command palette's "Create incident". Old `/incidents?action=create[&system=]` links forward to `/incidents/new`.
- Saving a new incident opens it (replacing the editor in history); saving an edit returns to the incident. Cancel goes back where you came from and asks before discarding changes.
- The `IncidentEditor` dialog component was removed (it was internal to the package).

The AI assistant's docs index reflects the updated incident guides (open and resolve an incident, silence alerts, the incidents concept page and the command palette guide).
