---
"@checkstack/maintenance-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/dashboards-frontend": minor
---

Wall screen contributors.

- Maintenance contributes hatched maintenance windows and the next maintenance start within 24 hours to triage's wall screen (`triageTimelineExtensionPoint`), gated by `maintenance.read`.
- Catalog's triage system directory implements `listReadableSystemIds` (all systems for a service; the caller's accessible systems otherwise) and `listSystemIdsForTeams` (owner/editor grants of the given teams), used by the wall and wall links.
- The home dashboard view uses the read-only kiosk layout when Home runs in wall mode (`/?kiosk&view=dashboard`).
