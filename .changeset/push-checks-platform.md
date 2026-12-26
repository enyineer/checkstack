---
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": minor
---

Push checks platform support: a health-check strategy can declare `capabilities.execution: "push"` (default `"pull"`, so every existing strategy is unchanged).

- `healthcheck-backend-api`: new `execution` capability with `strategyExecution` / `isPushStrategy`, optional `createObservationClient` and `loadLastObservation` on a strategy, and the `healthcheckServices.pushRunRecorder` service (`PushRunRecorder`) through which a push plugin records a received call or a synthesized missed call as a run.
- `healthcheck-backend`: the executor, the schedule reconciler (which now takes the strategy `registry` and cancels a stale job), adaptive timeouts and the slow-check classifier skip push strategies; a satellite assignment of a push check is refused with a clear message (associate, create-and-assign, check defaults); "Test now" grades the last received call instead of probing; the run recorder reuses the shared post-run path and can stamp a run at its deadline.
- `backend-api` and `backend`: `rpc.registerHttpHandler({ handler, mount: { segment, secretPathSegments }, maxBodyBytes })` mounts a handler at a short, stable `/api/<segment>` path that does not carry the plugin id. It runs before platform authentication, never shadows a plugin, is never served on a custom public domain, may declare a body limit below the platform default, and has its secret path segments redacted from request logs.
- `healthcheck-frontend`: the check editor hides the location pickers and the check interval for a push check.

- `healthcheck-backend-api`: collectors can set `defaultRulesWhenUnruled` so an entry with no rules is graded by the contract defaults on every path; strategies can implement `expectedIntervalSeconds`, which the platform stores as a push check's `intervalSeconds`. `PushRunRecorder` calls take an `idempotencyKey` and report `duplicate`.
- `healthcheck-backend`: new nullable `health_check_runs.idempotency_key` (unique where set; migration 0028, existing rows untouched) so a retried or recovered push run records once; push runs carry the source label "Push".
