---
"@checkstack/healthcheck-smtp-backend": minor
"@checkstack/net-probe-utils": minor
"@checkstack/healthcheck-common": minor
---

New SMTP health check: banner, EHLO capabilities, STARTTLS or implicit TLS with certificate metrics (`tlsEstablished`, `certValid`, `certDaysRemaining`, ...), sign-in as a metric (a `535` is `authenticated: false`, never an error) and a recipient check (MAIL FROM, RCPT TO, RSET, nothing is sent). Credentials are never sent over an unencrypted connection unless allowed. Adds `@checkstack/net-probe-utils` (guarded, pinned sockets, STARTTLS upgrade with an injection check, line reader, TLS peer description) and the shared `tlsSessionResultFields` helper in `@checkstack/healthcheck-common`.
