---
"@checkstack/satellite-backend": patch
"@checkstack/satellite-common": patch
---

Satellite pages update as soon as a satellite connects or disconnects. A satellite whose connection closes during sign-in is no longer shown as connected. Deleting a satellite always cleans up its health check assignments and problems, even if one cleanup step fails for a while.
