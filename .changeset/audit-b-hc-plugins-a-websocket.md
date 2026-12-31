---
"@checkstack/healthcheck-websocket-backend": patch
"@checkstack/healthcheck-execution": patch
---

WebSocket checks with several items work reliably.

- Message items take turns on the connection, in the order of the check, so each one gets the reply to its own message. The close item runs last wherever it stands. The waits of the items add up: give the check a time limit that covers them.
- An item that waits for a message no longer waits its full time on a connection the server has closed.
- The items of every health check now start in the order of the check, after all their secrets and templates are ready.
