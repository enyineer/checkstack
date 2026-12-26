---
"@checkstack/healthcheck-websocket-backend": minor
"@checkstack/backend-api": minor
---

New WebSocket health check: `ws://` and `wss://` with headers, subprotocols and a bearer token; connection, message (send and expect a reply, `firstMessageMs`) and close (`closeCode`) items. Direct connections are pinned to the address the egress guard validated, which closes the DNS rebind gap; with `HTTP_PROXY` or `HTTPS_PROXY` the proxy is the egress boundary. `@checkstack/backend-api` now exports `resolveEgressProxy` from its main entry.
