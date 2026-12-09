---
"@checkstack/backend": patch
---

On shutdown, run the quiesce hooks first, send a 1001 "going away" close frame to every open WebSocket so clients reconnect to another pod at once, and stop the metrics exporter before the database closes.
