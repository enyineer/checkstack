---
"@checkstack/auth-backend": patch
"@checkstack/auth-backend-api": minor
"@checkstack/backend-api": minor
"@checkstack/backend": patch
---

Sign-in limits count each person separately.

- Without a reverse proxy, limits use the address the connection comes from, so people no longer share one counter and lock each other out.
- In production, Checkstack logs a warning while `CHECKSTACK_TRUSTED_PROXY_HOPS` is not set. Set it to the number of your reverse proxies.
