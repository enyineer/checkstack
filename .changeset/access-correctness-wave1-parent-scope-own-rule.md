---
"@checkstack/backend-api": patch
"@checkstack/common": patch
"@checkstack/auth-frontend": patch
"@checkstack/ai-backend": patch
---

Security fix: procedures scoped by a parent (`instanceAccess.parentScope`, for example "incidents for system X") now enforce their own access rule. Before, anyone who could read the system could call `incident.getIncidentsForSystem` (and the maintenance, SLO, health, dependency, anomaly and acknowledge equivalents) without holding `incident.incident.read`.

A call is now allowed when the caller holds the procedure's own rule (anonymous: in the Anonymous role) and has access to every parent, or, for users and applications, when a team grants them the matching action on every parent (a team that can read system S may read S's incidents; a team that can manage S may do manage-level things on S's attached data). The bulk (`recordKey`) variant applies the same check per record. The frontend gate (`resolveProcedureGate`, `useProcedureAccess`) and the AI tool visibility follow the same rule.

Callers who relied on system access alone now need the feature rule or a team grant, for example health-check configuration and association reads on a system need `healthcheck.healthcheck.read`.
