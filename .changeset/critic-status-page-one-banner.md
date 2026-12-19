---
"@checkstack/status-page-common": patch
"@checkstack/status-page-frontend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/api-docs-common": patch
"@checkstack/api-docs-backend": patch
"@checkstack/backend": patch
"@checkstack/auth-backend": patch
"@checkstack/backend-api": patch
"@checkstack/ai-backend": patch
---

A public status page shows one overall verdict. The page header and the banner widget now use the same rollup (`rollupOverallStatus`) and the same words, and a page with a banner widget no longer shows a second, different banner above it (it said "Major outage" over "Partial system outage").

Messages that tell you where a page is now name real settings pages: the API reference and the OpenAPI description point to Settings > Teams and access > Applications, the sandbox readiness hint to Settings > Script packages > Sandbox. `check:docs-ui-paths` now also checks such locations in source text. The docs index reflects the updated status page and UI guard docs.
