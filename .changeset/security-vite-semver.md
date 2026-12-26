---
"@checkstack/announcement-frontend": patch
"@checkstack/backend": patch
"@checkstack/dev-server": patch
"@checkstack/frontend-api": patch
"@checkstack/ui": patch
"@checkstack/scripts": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/queue-bullmq-backend": patch
---

Security: bump vite to ^8.3.7 (CVE-2026-140097) and semver to ^7.8.6 (CVE-2026-137201). bullmq moves to ^6.7.14, which depends on the fixed semver, so no override is needed. New plugin scaffolds pin the fixed vite.
