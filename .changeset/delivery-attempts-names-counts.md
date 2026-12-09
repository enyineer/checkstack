---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": patch
"@checkstack/notification-frontend": patch
---

Delivery attempts: `getDeliveryAttempts` additively returns `statusCounts` (exact success and failure counts across every page for the same filters), so the page's summary no longer counts only the visible rows. Channels show their display name ("Email (SMTP)") instead of the qualified id, and a failure always records a readable reason, even when a channel reports an empty error.
