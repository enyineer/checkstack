---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/maintenance-backend": patch
---

Notifications show their times on the reader's clock, and the list of deliveries says who got what.

- `notifyFollowers` and `notifyUsers` take optional `details` with labeled times. They are stored with the notification (new column `details`, nothing to migrate by hand) and written in the reader's time zone. Maintenance notifications use it.
- Settings, Notification routing, **Deliveries** names the person and the notification of each delivery. `getDeliveryAttempts` returns `recipientName` and `notificationTitle`.
- The inbox shows its count only once it is known, and offers "Mark all read" only when something is unread.
- Read notifications are kept for the days you enter only while deleting is on: the field is hidden otherwise.
