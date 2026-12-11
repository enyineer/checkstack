---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

Add the service procedure `listUserIdentityFacts` (callable by the notification plugin only): pages through users with their email, whether it is verified or a directory placeholder, and their sign-in account ids per provider. Personal notification channels use it to match directory entries to people.
