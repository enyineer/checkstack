---
"@checkstack/frontend-api": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/ui": patch
---

Opening a health check run keeps the run history as it was: its filters, page, date range and scroll. Routes that render one page now share a page component (the shell reuses it for routes that pass the same `load`), so moving between them no longer remounts it; the runs list also keeps its page in the URL. Tab strips that overflow get scroll chevrons and scroll sideways with the mouse wheel, and the result viewer shows numbers without floating-point noise (`407.4`, not `407.3999999999995`).
