---
"@checkstack/healthcheck-ping-backend": minor
---

Ping supports IPv6. The ICMP ping item has a new optional IP version (`auto`, `4`, `6`): `auto` pings an IPv6 literal over IPv6 and lets the system choose for a hostname. macOS uses `ping6`, which has no per-reply timeout, so the run is bounded with an overall deadline.
