---
"@checkstack/healthcheck-mail-roundtrip-backend": minor
---

New mail delivery health check: sends a probe mail through an SMTP server and waits for it in an IMAP mailbox, reporting `delivered`, `accepted`, `sendMs` and `deliveryMs`. Refusals and a mail that does not arrive in time are metrics.
