---
"@checkstack/notification-backend": patch
---

Two people can no longer share an active personal address. A paused address
asks for a new proof when somebody else holds it or it was gone for more than a
week, instead of resuming on its own. A directory sync no longer overwrites an
address the person confirmed while it ran. Existing shared addresses keep the
newest proof active; the others are paused until confirmed again.
