---
"@checkstack/healthcheck-pop3-backend": minor
---

New POP3 health check: implicit TLS or STLS, USER/PASS sign-in and the maildrop message count and size (STAT). A `-ERR` greeting, a refused login and an empty maildrop are metrics.
