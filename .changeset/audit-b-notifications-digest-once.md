---
"@checkstack/notification-backend": patch
---

A digest is sent once when sending takes long.

With many digests due at the same time, a second server could start on the same digests while the first was still sending. Each digest is now claimed again right before it is sent, and one digest that fails no longer holds up the others.
