---
"@checkstack/satellite-backend": patch
---

On a graceful backend shutdown, send satellites a 1001 close frame so they reconnect to another pod, and wait for in-flight satellite messages and the "disconnected" status writes before the database closes.
