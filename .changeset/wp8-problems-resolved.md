---
"@checkstack/problems-common": major
"@checkstack/problems-backend": minor
"@checkstack/automation-backend-api": major
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": patch
"@checkstack/oncall-backend": patch
"@checkstack/ai-backend": patch
---

The problem lifecycle moment "it is over" is now called `resolved` everywhere, matching the incident wording. The hook is `problems.problem.resolved` (the old id `problems.problem.closed` stays a `legacyIds` entry and the delivery queue stays pinned to it, so queued deliveries drain); `problems.problem.flapping` is announced as `problems.problem.flapped` the same way. The automation trigger is `automation.problem_resolved` ("Problem resolved"); `problem_closed` stays an alias, and migration 0022 of `@checkstack/automation-backend` rewrites every stored reference (saved automations, runs, wait locks, dwell timers, window events, run state), so saved automations keep working without any action. The timeline event and the problem state stay `closed`.

BREAKING CHANGES:

- `problemHooks.closed` and `ProblemTriggerEvent` `"closed"` are now `problemHooks.resolved` and `"resolved"` (`@checkstack/problems-common`); `trigger.payload.event` is `"resolved"` for that moment.
- `automationPrimitiveIds.problemClosed` is `automationPrimitiveIds.problemResolved` (`automation.problem_resolved`).
