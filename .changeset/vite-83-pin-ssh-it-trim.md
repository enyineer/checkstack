---
"@checkstack/announcement-frontend": patch
"@checkstack/dev-server": patch
"@checkstack/frontend-api": patch
"@checkstack/ui": patch
"@checkstack/scripts": patch
"@checkstack/test-utils-backend": patch
---

Pin vite to ~8.3.7 (still past CVE-2026-140097): with vite 8.4.0 the command palette intermittently closed right after opening on Home. The SSH test helper now trims command output like the production SSH client, so collectors parse the same output in integration tests as in a real run.
