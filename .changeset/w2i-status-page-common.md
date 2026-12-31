---
"@checkstack/status-page-common": major
"@checkstack/status-page-backend": major
---

Status pages answer a visitor honestly. A subscription form or a mail link that did not work is never answered with a thank-you, a page that took too many new subscribers says so, and the block settings no longer mention internal words.

The page's overall status counts an uptime block by the system's status of right now (`currentStatus`), not by the worst part of today. The published page also tells whether a new address has to be confirmed (`emailConfirmationRequired`), and the uptime of system health blocks says over how many days it was measured (`uptimeDays`).

BREAKING CHANGES:
- `subscribeToStatusPage` returns `{ ok: true }` or `{ ok: false, reason: "tryLater" }`.
- `verifyStatusPageSubscription` and `unsubscribeFromStatusPage` return `{ ok: true }` or `{ ok: false, reason: "unknown" | "closed" }`.
- `publicStatusToKind({ status: "partial_outage" })` is `down` (it was `degraded`).
- The labels of `maintenance` and `unknown` are "Maintenance" and "Status not available".
