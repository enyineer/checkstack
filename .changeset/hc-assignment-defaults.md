---
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
---

Add check-level assignment defaults with per-system overrides.

- A health check can carry `assignmentDefaults` (thresholds, recovery time, locations, environments, notification policy, retention). Every assigned system follows them unless it overrides a setting; a change to the defaults rewrites every following assignment in the same transaction and reschedules it.
- Assignments record `inheritedFields`. `associateSystem` and `createAndAssign` accept `inherit`, the exact list of settings that follow the defaults; without it a new assignment follows the defaults for every setting it does not name and an existing one keeps its list minus what the call names, so callers that send no `inherit` behave as before.
- `updateRetentionConfig` with a value overrides; `null` returns the system to the check's default.
- `getSystemAssociations` and `getConfigurationAssignments` return `retentionConfig` and `inheritedFields`.
- Migration `0027_little_sinister_six` adds the columns and marks every existing setting that already held the platform default as inherited, so no effective value changes.
- GitOps: the `Healthcheck` kind takes `assignmentDefaults`; a `System.healthchecks` entry follows the defaults for the fields it leaves out.
- AI: `healthcheck.propose` accepts `assignmentDefaults`, and the propose and update dry runs summarise the draft with the editor's plain-language review; the update diff describes rule changes in sentences. The onboarding guidance covers rule groups, severity, optional rules, match modes, `expectedType`, check-level defaults and the test-then-assert workflow.
- `getStrategies` serves each strategy's `icon` and `templates`.
- A deleted satellite is also removed from check-level defaults.
- `HealthCheckConfiguration` is now the type inferred from `HealthCheckConfigurationSchema` (it was a hand-written twin that lacked new fields).
