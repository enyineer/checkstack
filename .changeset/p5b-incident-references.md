---
"@checkstack/incident-common": major
"@checkstack/incident-backend": minor
---

Incidents get a human reference, `INC-<n>`, from a per-instance sequence. The migration numbers existing incidents in creation order and moves the sequence past them. The reference is returned on every incident (`number`, `reference`), matched by the incident search (`INC-208`, `208`, `#208`) and accepted by `incident.get` in place of the id (read access is re-checked on the resolved incident; team-grant-only readers still need the id). The incident backend also contributes open incidents, status forced by a health override, and incident activity to the system hub.

BREAKING CHANGES:
- `IncidentSchema` (and every incident payload) now requires `number` and `reference`; clients constructing incident objects must include them.
