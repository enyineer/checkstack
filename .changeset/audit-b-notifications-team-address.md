---
"@checkstack/notification-backend": patch
---

A team channel is unconfirmed from the moment its address changes.

A failure while a new address was saved could leave the channel marked as confirmed although nobody had confirmed the new address. The confirmation is now withdrawn first. Names of team channels may no longer contain line breaks or other control characters.
