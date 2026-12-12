---
"@checkstack/automation-common": minor
---

Add the run-retention settings: `runRetentionSettings` (get / update procedures `getRunRetentionSettings` / `setRunRetentionSettings`, default on, 90 days), the standalone `automation.settings.manage` access rule with its `manageSettings` capability (admin level), and the Settings > Organization > Automations page (`automationSettingsPage`, routes `automation.settings` / `automation.settingsSection`).

`StepTestResultSchema` gains an optional `artifactError`: the artifact a real step test returned does not match its type.
