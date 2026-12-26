---
"@checkstack/automation-backend": minor
"@checkstack/oncall-backend": minor
"@checkstack/voice-backend": minor
"@checkstack/secrets-backend": minor
---

Automations, on-call schedules and escalation policies, call flows and secrets announce `core.resource.created`, `updated` and `deleted` from every write path.

- Automations: the one write path (RPC, AI, GitOps, templates) announces; enable and disable is an `updated` of `status`; the boot migrations (webhook subscriptions, definition upgrades) announce the rows they write. `AutomationWrites` gains `toggle`, and `createAutomationWrites`, `runWebhookSubscriptionMigration` and `runDefinitionUpgradeMigration` take an `emitHook`.
- On-call: schedule and policy writes, overrides and attachments (an `updated` of the linked schedule and policy) and the user, team, system and group cleanups announce.
- Voice: call flow create, update and delete announce, including the default flow a write displaced.
- Secrets: created, rotated (`updated` of `value`), policy updates and deletes announce the secret name, never a value.
