---
"@checkstack/automation-backend": patch
"@checkstack/automation-common": patch
"@checkstack/common": minor
"@checkstack/ai-backend": patch
"@checkstack/backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/healthcheck-script-backend": patch
---

The automation definition column is typed from `AutomationDefinition`, so no cast erases it, and the definition upgrade writes only a definition that validates (a row that does not is logged and left unchanged). `@checkstack/common` adds `toRecord`, which replaces every `as unknown as Record<string, unknown>` cast.
