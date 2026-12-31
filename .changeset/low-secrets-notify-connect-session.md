---
"@checkstack/notification-backend": patch
"@checkstack/notification-frontend": patch
---

Connecting a notification account finishes only in the browser session of the person who started it.

A callback without a signed-in session, or with another person's, connects nothing. The browser goes to the notification settings, asks for a sign-in when needed, and shows why nothing was connected. The reason a connection failed is now shown there for every linked channel, and next to **Test sign-in**.
