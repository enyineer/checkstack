---
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/ai-backend": patch
---

Finish the form refactor wave. The `maintenance.add_update` status change, `dependency.create` impact, `catalog.update_metadata` strategy and `notification.send` importance automation configs now carry enum labels, and `maintenance.set_system` edits its window length with the duration input (stored in minutes as before). `@checkstack/maintenance-common` exports `MAINTENANCE_STATUS_LABELS`. The form guards are strict (no baseline) and also audit actions registered after plugins are ready. The AI docs index reflects the updated forms and fields guide (settings pages, hand-built forms, GitOps specs derived from forms, and the guard list).
