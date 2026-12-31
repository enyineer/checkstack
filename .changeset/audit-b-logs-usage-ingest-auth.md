---
"@checkstack/ingest-utils": minor
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/telemetry-backend": patch
---

A sender with a wrong token no longer blocks others behind the same address.

Logs, metrics, traces and webhook deliveries with a valid token or secret are accepted whatever else comes from their address. Only requests that fail the check count against the address, and only those get `429` once there are too many. The address follows `CHECKSTACK_TRUSTED_PROXY_HOPS`, like the sign-in limits. Many wrong tokens at once use a few database connections at most, and a token the server has accepted before is checked ahead of them. When very many unknown tokens wait, further ones get `429` and the sender tries again. A satellite that forwards for several streams sends its batch again as a whole then, and nothing of it is stored twice.

`@checkstack/ingest-utils` exports `refuseUnauthenticated` and `TooManyLookupsError`, which `verify` throws when a token cannot be checked now.
