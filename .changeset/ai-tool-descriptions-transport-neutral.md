---
"@checkstack/catalog-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/logstream-backend": patch
---

Rewrite hand-authored AI tool descriptions transport-neutrally: they no longer say "a person must approve" or "never deletes directly" (true only in the in-app chat; over MCP a write applies directly once the client's own approval passes). Descriptions now state the effect plainly.
