---
"@checkstack/healthcheck-tcp-backend": patch
---

Fix a backend crash when a TCP health check targets a closed or unreachable port. Bun reports a refused connection by rejecting the promise returned by `Bun.connect(...)` (and via `connectError`), not via the socket `error` handler; that promise was never observed, so every refused probe raised an unhandled rejection that killed the whole backend process. The default socket factory now funnels all failure channels into a single settle-once rejection, so a refused/unreachable port is reported as a transport failure (run unhealthy, `error` set) instead of crashing.
