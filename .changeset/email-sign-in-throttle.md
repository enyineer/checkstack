---
"@checkstack/auth-backend": patch
---

Throttle email/password sign-in per account, independent of the client IP. No configuration changes are needed.

better-auth's limiter keys on the client IP, which comes from a spoofable `X-Forwarded-For` unless `CHECKSTACK_TRUSTED_PROXY_HOPS` is set. `POST /api/auth/sign-in/email` now also counts FAILED sign-ins per normalized email on the shared database counter used by the LDAP login throttle (30 failures per 15 minutes, separate counter namespace). Over the cap, further sign-ins for that email get `429` with a generic message that does not reveal whether the account exists. Successful sign-ins are never counted. Store errors fail open (the IP limiter still applies).

State and scale: the counter lives in the shared `ai_rate_limit` table, so the cap holds across every pod.
