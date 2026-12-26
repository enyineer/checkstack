---
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-execution": minor
---

Add "Test now" and stored run captures.

- `testNow` runs a health check draft once and returns a `ResultEnvelope` without storing anything. The draft is validated in full (every issue at once), an edited check's stored secrets are merged in, the save-path secret guards apply, the run context comes from the chosen system and environment, and every resolved secret is masked. It runs on the core through the same engine hooks as a scheduled run, or on an online satellite. Each caller may test 10 times per 60 seconds (shared cache, `TOO_MANY_REQUESTS` with `retryAfterMs`). An edited check needs manage access, the chosen system needs read access.
- Every run insert path (scheduled runs and satellite ingest) lifts each collector's transient `_capture` out of the result and stores it in `health_check_run_captures` in the same transaction. Failing runs keep their capture until the run is deleted (cascade); passing runs keep only the latest capture per check, system, environment and location. `getRunCaptures` is authorized exactly like `getRunById`.
- The AI onboarding guidance tells the agent to test a draft with `healthcheck.testNow` before proposing it.
- Guard tests pin that a degraded run stays degraded (a warning) in the run engine, the state evaluator, problem severity, notification importance and the status page.
