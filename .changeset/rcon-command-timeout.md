---
"@checkstack/healthcheck-rcon-backend": patch
"@checkstack/test-utils-backend": patch
---

RCON commands time out instead of hanging on a silent server: the strategy's `timeout` now bounds each command, a timeout is reported as a transport error and the socket is closed. The shared test RCON server sends its two auth packets in separate writes so one-packet-per-event clients such as `rcon-srcds` authenticate.
