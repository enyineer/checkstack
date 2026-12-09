---
"@checkstack/catalog-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/status-page-frontend": patch
---

Fix horizontal overflow on phones: the environment picker shows only its icon below the `sm` breakpoint so the top bar fits at 375 px, and the system Overview, automation editor and status-page builder grids no longer let a wide child push the page past the screen edge.
