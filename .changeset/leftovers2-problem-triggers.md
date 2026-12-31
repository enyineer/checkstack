---
"@checkstack/problems-common": minor
"@checkstack/problems-backend": minor
"@checkstack/automation-backend": minor
---

Automations can react to problems: the triggers Problem opened, Problem escalated, Problem flapping, Problem recovered and Problem closed (`automation.problem_*`) fire for every problem kind, also while its notifications are muted, with the problem in `trigger.payload`. The problems outbox emits one `problemHooks` hook per lifecycle event after the kind's notifications and link hooks (at least once), `createProblemsTestEnv` records them in `triggers`, the automation guidance explains them and the "AI first look at a critical problem" template shows them in use.
