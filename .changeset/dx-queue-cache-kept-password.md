---
"@checkstack/queue-common": minor
"@checkstack/cache-common": minor
"@checkstack/queue-backend": patch
"@checkstack/cache-backend": patch
"@checkstack/queue-frontend": patch
"@checkstack/cache-frontend": patch
"@checkstack/backend": patch
"@checkstack/ui": patch
---

Saving or testing the queue or cache settings with the password field left empty uses the stored password. Before, the connection test failed, or the running instance switched to a connection without the password. The settings page now says that a password is stored, and the API no longer sends the submitted password back.
