---
"@checkstack/automation-backend-api": major
"@checkstack/automation-backend": minor
"@checkstack/automation-common": major
"@checkstack/automation-frontend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/template-engine": patch
"@checkstack/healthcheck-backend-api": patch
"@checkstack/ai-backend": patch
---

An automation that names something that does not exist is reported when you save it.

- Saving refuses a template that can never resolve (an unknown trigger, step, artifact or variable) and warns about a field the trigger does not list. Before, the text was silently empty when the automation ran.
- The health-check number trigger refuses a field that is not part of a check result, such as `p95LatencyMs`, which never fired. Use `latencyMs` or a collector value, or a condition on `health.system.p95_latency_ms`.
- Automations you already have keep running, and can be edited even when they contain such a reference.
- Health-check triggers now carry the system name, the check name and the environment, so `{{ trigger.payload.systemName }}` works.

For plugin authors: a trigger can declare `validateConfig`, a numeric trigger `describeInvalidField`, and an entity trigger's `toPayload` may be async.

BREAKING CHANGES:
- `automation.createAutomation` and `automation.updateAutomation` answer the automation with an optional `warnings` list.
- Declare every field your payload can carry in `payloadSchema`: a reference to an undeclared field is shown to the author as a warning.
