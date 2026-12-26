---
"@checkstack/automation-backend": minor
---

Make automation artifacts trustworthy and bounded.

- Every artifact an action produces is validated against its declared type's zod schema before it is recorded or exposed as `artifacts.<id>.<name>`. An artifact the type rejects, or a type that was never registered, fails the step with an error naming the action, the type and every issue. Registering an artifact type whose schema is not a zod object now fails boot.
- `consumes` no longer hands a run without a context key the newest artifact of that type from ANY earlier run (which could be another system's incident). Without a context key, only artifacts of the current run are used; with a context key, the newest artifact of that context key from any run is used, as before.
- The artifact store drops the unused `find` / `findAll` lookups and the always-true `onlyOpen` option. "Open" means not explicitly closed (`closed_at IS NULL`); nothing closes an artifact until the artifact lifecycle lands.
- New run retention: a daily job deletes finished runs (with their steps and artifacts) older than the configured number of days (default 90). Pending, running and waiting runs are never deleted, and a run holding the newest artifact per (automation, context key, action) or per (automation, context key, artifact type) is kept so later runs for the same entity still find it. Configure it with `automation.getRunRetentionSettings` / `automation.setRunRetentionSettings` or on Settings > Organization > Automations.
- New indexes on `automation_artifacts` (run, step, context and action) and `automation_runs.finished_at`; artifacts that `maintenance.clear_system` recorded under `maintenance.window` are re-typed to `maintenance.cleared_windows`, and stored `artifacts.<id>.window` references to a clear-system step are rewritten to `.cleared_windows`.
- Definition upgrades (the legacy flapping trigger rewrite and the `.cleared_windows` reference rewrite) live in one registry that runs on boot AND on GitOps import, so a stale repository file can no longer write the old shape back. An imported spec that needed an upgrade gets a sync warning naming the automation and the change to make in the repository.
- "Test this step" validates the artifact a real test run returns against its type and reports a rejected one as `artifactError` with the same message a real run fails with. Nothing is recorded.
