---
"@checkstack/healthcheck-tls-backend": patch
---

The TLS certificate item now reports `valid` only for a certificate that is trusted, issued for the checked host name and within its validity dates. New results `trusted` and `selfSigned` can be used in rules.

Checks of hosts with a self-signed, privately issued or wrong-name certificate (with "Reject untrusted certificates" off) turn unhealthy after the upgrade, because the default rule requires `valid`. Remove that rule, or replace it with one on `daysRemaining`, to keep them healthy.
