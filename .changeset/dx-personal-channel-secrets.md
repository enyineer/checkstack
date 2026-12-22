---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": patch
"@checkstack/notification-frontend": patch
---

SECURITY: the secrets of a person's own notification channels are encrypted.

The app token of a personal Gotify channel, the user key of Pushover and the signing secret of a personal webhook were stored in the clear and sent back to the browser of their owner. They are encrypted now, reads leave them out, and the form says which ones are stored. Existing values are encrypted automatically after the upgrade; nobody has to enter them again.

Also fixed:
- Unlinking a chat account deletes its stored access and refresh token. Before, both stayed in the database.
- Switching a channel off and on keeps its settings.
