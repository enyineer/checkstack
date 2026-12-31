---
"@checkstack/integration-common": major
"@checkstack/integration-backend-api": minor
"@checkstack/integration-backend": minor
"@checkstack/integration-frontend": minor
"@checkstack/automation-backend": minor
"@checkstack/oncall-backend": minor
"@checkstack/voice-backend": minor
"@checkstack/ai-backend": minor
"@checkstack/oncall-goalert-backend": minor
---

Deleting a connection says what uses it.

- The question lists the automations, on-call schedules, synced tools and voice calls that use the connection, by name: "3 automations and 1 on-call schedule use it and stop working." It names only what you may see and counts the rest. When that cannot be read, it says so.
- New read `integration.getConnectionUsage`, also for the assistant and other AI tools.
- New extension point `integration.connectionUsage` (`connectionUsageExtensionPoint`): a plugin that stores connection ids reports its uses.
- A provider can say what uses its connections with `usedBy` (default "Automations"). GoAlert says "On-call schedules" instead of promising automations.
- A connection says **Not tested yet**, **Working** or **Not working** with the reason.

BREAKING CHANGES:

- `IntegrationProviderInfo` has the new required field `usedBy`. Add it where you build such entries yourself, for example in test data. A provider definition may leave `usedBy` out and then says "Automations".
