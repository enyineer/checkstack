---
"@checkstack/status-page-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/notification-backend-api": patch
---

The link in a status page mail opens the status page.

Subscribers got a "View details" link that did not work in a mail program and pointed into the signed-in app. The mail now links to the public page, on its own domain when that is verified.
