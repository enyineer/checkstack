---
"@checkstack/dependency-backend": patch
---

Register the dependency cascade notification subscriptions (per system and per group). The backend sent cascade notifications against them but never declared the specs, so the notification service rejected them and subscribers received nothing.
