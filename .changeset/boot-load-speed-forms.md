---
"@checkstack/gitops-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/status-page-frontend": patch
---

Config forms re-validate once the lazily loaded JSON-Schema validator (Ajv) is ready, and a submit is blocked (never reported valid) while it is still loading.
