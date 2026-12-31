---
"@checkstack/notification-backend": patch
---

Upgrading from 0.x converts all subscriptions into follows on the first start. Several alert types were converted at the same time and could block each other in the database, so one of them was only converted on the next start.
