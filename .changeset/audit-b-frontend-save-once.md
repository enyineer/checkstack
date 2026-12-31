---
"@checkstack/ui": minor
"@checkstack/ai-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/storage-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/voice-frontend": patch
---

Holding or double-pressing Ctrl/Cmd+S on a "New ..." page creates one record, not several.

`useSaveShortcut` needs a `pending` value: whether a save is running, the same value the save bar gets.
