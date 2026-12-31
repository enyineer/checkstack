---
"@checkstack/healthcheck-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/catalog-common": minor
---

The `Healthcheck`, `Automation`, `Satellite`, `System`, `Group` and `Environment` GitOps kinds derive their spec schemas from the same forms as their editors and contracts (`toGitOpsSpec`), so a new field cannot be missed in GitOps again. Existing YAML keeps parsing; a guard test freezes the documented examples. `catalog-common` exports `CreateSystemInputSchema` and `CreateGroupInputSchema`.
