---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
---

Automation procedures now declare AI exposure: listing, reading, enabling/disabling and manually running automations, plus run listing, run detail and cancel, are available to AI agents as tools (`automation.listAutomations`, `automation.getRun`, ...). Create, update, delete, script test and the trigger/action/artifact catalogs are covered by the existing hand-authored tools. `listAutomations` gained an optional `query` input (case-insensitive name/description match in SQL, backwards compatible); `listAutomationTemplates` and `listMigrationFailures` return lean model-facing projections (the legacy provider config is never sent to a model).
