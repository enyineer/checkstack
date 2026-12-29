---
"@checkstack/notification-backend-api": minor
"@checkstack/notification-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/status-page-common": patch
"@checkstack/status-page-frontend": patch
---

Mails to the subscribers of a status page are private where they must be, and they arrive.

- Subscribers get no mail about an incident or a maintenance that a team keeps private.
- Creating or updating an incident no longer waits until every subscriber was mailed. The mails go out in the background.
- A mail the mail server did not take is sent again, only to the person who missed it. Without a working email channel, the failed mails show up on the queue page and in the log.
- Subscribing again after an error sends the confirmation mail, without a wait of 5 minutes.
- Choosing other updates or systems for an address that already gets mails takes effect after its owner opens the link in the mail that follows.
- For plugin authors: `NotificationAudienceEvent` has a `deliveryKey`, the same for every attempt to deliver a notification.
