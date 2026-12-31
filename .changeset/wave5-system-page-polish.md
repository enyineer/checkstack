---
"@checkstack/catalog-frontend": minor
"@checkstack/dependency-frontend": minor
"@checkstack/automation-frontend": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-common": minor
"@checkstack/frontend": minor
"@checkstack/frontend-api": minor
"@checkstack/triage-common": minor
---

System page polish. The "Depends on" rail rows show how long each upstream has been down ("down for 12 m"). `automation.listAutomations` takes an optional `systemId`, the Automations list filters on `?system=` (alias `?systemId=`) with a removable chip, and the Automations tab links to it. The Dependencies tab gets an empty-state call to action that opens the add form, gated on the dependency create capability. The group crumb links to the Systems list filtered with `?group=`, lists further groups in a "+N" popover (`PageCrumb.more`), and inserted crumbs sit right after "Systems" on deeper routes.
