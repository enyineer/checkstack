---
"@checkstack/signal-frontend": patch
---

Reconnect right away (with a small jitter) when the server closes the signal WebSocket with 1001 "going away", instead of waiting for the failure backoff.
