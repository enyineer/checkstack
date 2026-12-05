---
"@checkstack/notification-backend": patch
---

Fix Discord (and any other channel whose admin config has no required fields) failing with "Channel not configured by administrator". When an admin never saved a config for such a strategy, the stored config was missing and both test notifications and real deliveries were skipped. The strategy service now falls back to the schema defaults when nothing is stored and the schema accepts an empty object.
