---
"@checkstack/healthcheck-backend": patch
"@checkstack/notification-backend": minor
"@checkstack/notification-backend-api": minor
"@checkstack/status-page-backend": minor
"@checkstack/status-page-backend-api": minor
---

Status page emails about a status change are now written for the public. They name the system as the page does, say whether it is down, degraded or fine again, and link to the status page. The name of the check, the environment and the error are no longer sent. Notifications that no block of a page stands for, such as anomalies and missed SLOs, are no longer emailed to subscribers.

For plugin developers: a status page widget can declare `publicMessage` on its `subscriptionCategory` to word its emails, and a notification audience sink receives `resourceStatuses`.
