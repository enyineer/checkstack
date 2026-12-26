---
"@checkstack/satellite-backend": patch
---

Register the "Satellite connectivity" notification subscription. The backend sent connected and offline notifications against it but never declared the spec, so the notification service rejected them and subscribers received nothing.
