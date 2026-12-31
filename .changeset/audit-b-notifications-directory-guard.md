---
"@checkstack/notification-backend": patch
---

An incomplete Backstage user list no longer pauses everyone's alerts.

When the directory lists nobody, or more than half of the connected people are missing from it, the sync now fails with an explanation and changes nothing. Before a single address is paused, the directory is asked for that person.
