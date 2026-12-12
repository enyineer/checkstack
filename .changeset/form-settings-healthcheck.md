---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-frontend": minor
---

The platform notification defaults dialog is rendered by `SettingsForm`. Retention tiers, the recovery time and the check interval (editor and first-check wizard) use the duration input; stored units are unchanged. Threshold run counts show an inline error outside the schema bounds instead of silently clamping.
