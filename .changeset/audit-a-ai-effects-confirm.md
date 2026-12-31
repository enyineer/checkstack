---
"@checkstack/common": minor
"@checkstack/ai-common": minor
"@checkstack/auth-common": patch
"@checkstack/automation-common": patch
"@checkstack/cache-common": patch
"@checkstack/gitops-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/integration-common": patch
"@checkstack/logstream-common": patch
"@checkstack/metricstream-common": patch
"@checkstack/navigation-common": patch
"@checkstack/notification-common": patch
"@checkstack/oncall-common": patch
"@checkstack/outbound-proxy-common": patch
"@checkstack/pluginmanager-common": patch
"@checkstack/problems-common": patch
"@checkstack/queue-common": patch
"@checkstack/script-packages-common": patch
"@checkstack/secrets-common": patch
"@checkstack/storage-common": patch
"@checkstack/telemetry-common": patch
"@checkstack/tracestream-common": patch
"@checkstack/voice-common": patch
"@checkstack/backstage-common": patch
"@checkstack/ai-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
---

The assistant asks before it tests something or takes something away.

- Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
- A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
- Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
- Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
- An AI action in an automation no longer has the "Probe a URL" tool.
