---
"@checkstack/automation-backend": patch
"@checkstack/automation-frontend": patch
"@checkstack/backstage-frontend": patch
"@checkstack/catalog-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/integration-frontend": patch
"@checkstack/notification-frontend": patch
---

Notifications, automations and settings use the words of the pages.

- A health check notification says "down", like the pages, instead of "unhealthy".
- The runs list shows "Down", "Degraded" or "Up" for a health event instead of the raw value.
- The notification of a failing automation explains a known error in plain words; the raw text stays on the run.
- Quiet hours and daily summaries show their times like the time fields do, for example "10:00 PM".
- A run says "1 step worked".
- A new connection no longer tells you how to keep a stored secret.
- The step "Update system metadata" says what it is for, and an automation without steps says what to add.
