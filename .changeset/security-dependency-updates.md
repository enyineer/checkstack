---
"@checkstack/queue-api": minor
"@checkstack/backend-api": patch
"@checkstack/healthcheck-push-backend": patch
"@checkstack/healthcheck-mysql-backend": patch
"@checkstack/test-utils-backend": patch
"@checkstack/notification-backend-api": patch
"@checkstack/frontend": patch
"@checkstack/frontend-api": patch
"@checkstack/scripts": patch
"@checkstack/announcement-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/voice-frontend": patch
---

Updates dependencies with known security problems: mysql2, sanitize-html, cron-parser, Module Federation and several build tools. Saved schedules keep their times.

`@checkstack/queue-api` has a new `parseCron({ cronPattern, after, timezone })`, so plugins read cron patterns the same way as the platform.
