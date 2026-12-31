---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
---

Status page email subscribers only hear what the page itself shows. They no longer get the text of an incident or maintenance update for signed-in users, and hear nothing about a private incident or maintenance. `notifyFollowers` takes an optional `externalBody` for what readers without an account are told.
