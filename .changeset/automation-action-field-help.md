---
"@checkstack/common": patch
"@checkstack/ui": patch
"@checkstack/automation-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-script-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/ai-backend": patch
---

Add contextual help to the config fields of every built-in automation action.

- Each action field that needs more than its label now carries `x-help` (what it does, an example, how `{{ }}` templates apply, a common mistake). The automation editor shows it behind the "i" button and AI agents read the same text from `automation.getCapabilitySchema`.
- `DynamicForm` now renders the help button for every field kind: pickers (with or without the template toggle), multi-type editors, secrets, booleans, arrays and JSON records, not only plain text, enum and number fields.
- `getConfigMeta` merges metadata registered on an `.optional()` / `.default()` wrapper over the inner schema's metadata, so `withConfigMeta(requestTimeoutMs(), { ... })` no longer drops it.
- The docs index reflects the extended `x-help` section of the config schema guide.
