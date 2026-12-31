---
"@checkstack/tips-frontend": patch
"@checkstack/tips-backend": patch
"@checkstack/problems-backend": patch
"@checkstack/notification-common": patch
"@checkstack/notification-frontend": patch
"@checkstack/usage-reporting-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/announcement-backend": patch
---

First-run fixes.

- The tour offers only chapters and steps whose pages the caller can open; the Problems and Assistant chapters are registered on the backend, so a new admin is not prompted "New for you: Problems".
- The welcome card waits while a modal is open, only "Not now" dismisses it, and the New-for-you prompt never floats over a modal or a sticky save bar.
- First steps gains an admin-only "Turn on a delivery channel" step; the Notifications page and the Follow menu explain what to do without a connected channel.
- Notification routing cards drop the plugin id and use a named switch plus Set up.
- Usage-sharing levels read as one choice: included levels show "Included in <level>".
- Home lists only dashboard-only announcements, so an announcement shown as a banner appears once.
