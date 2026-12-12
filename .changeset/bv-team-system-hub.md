---
"@checkstack/common": minor
"@checkstack/backend-api": patch
"@checkstack/auth-frontend": patch
"@checkstack/test-utils-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/catalog-backend": patch
"@checkstack/healthcheck-frontend": patch
---

System hub fixes for a team that owns a system without a global role, found in the 1.0 browser verification:

- The Checks tab and the Overview's health-check card were empty for such a team although every call behind them succeeds: the hub's coarse read gate now also lets in a team grant on the system itself (what is attached to a system inherits read from it), while each query keeps its exact per-procedure gate.
- `useProcedureAccess` (and so `useGatedQuery`) gates a call of a `listFilter` list like the backend does: the global rule or a team grant giving a readable object of the type. It treated the call as open and fired a guaranteed 403 (the Automations probe for a team with no automation). New `resolveCallGate` in `@checkstack/common`; the test personas use it too.
- A `parentRecord` read (`getMaintenanceWindowsForRange`) no longer answers 403 to a team that owns the system when the result is simply empty; it is forbidden only when the caller has no grant of the parent type at all.
- The health-check overview and its card gate their environment and maintenance-window lookups on the caller's access and name a system's own environments without the global environment rule.
- The system rail lists a status page once per label instead of once per widget ("Test on Test" five times, "5 status page components").
