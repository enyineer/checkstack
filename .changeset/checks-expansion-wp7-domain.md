---
"@checkstack/healthcheck-domain-backend": minor
---

New Domain expiry check type: reads a domain's registration from the registry's RDAP service (IANA bootstrap), cached in the shared platform cache, and exposes `registered`, `daysRemaining`, `expiresAt`, `registrar`, status codes and nameservers.
