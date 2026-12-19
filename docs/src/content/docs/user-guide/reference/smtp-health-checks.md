---
title: "SMTP health checks"
description: "Check a mail server over SMTP: banner, EHLO capabilities, STARTTLS or implicit TLS with certificate metrics, sign-in and recipient acceptance."
---

The SMTP health check plugin (`healthcheck-smtp`) connects to a mail server and records what it said: the banner, the EHLO capabilities, the TLS session and, optionally, whether it accepts a login or a recipient. In the health check editor it is the **SMTP** type in the email category.

## What it checks

Three check items are available:

| Item | What it reports |
| --- | --- |
| **SMTP session** (`session`) | `ready`, `bannerCode`, `banner`, `ehloCode`, `capabilities`, `supportsStarttls`, `starttlsCode`, `authMechanisms`, `maxMessageSizeBytes`, `greetingMs`, `responseTimeMs` and the TLS fields below. |
| **SMTP sign-in** (`auth`) | `authenticated`, `attempted`, `authCode`, `authMessage`, `mechanism`, `skippedReason`, `authMs`. |
| **SMTP recipient check** (`recipient`) | `rcptAccepted`, `mailFromCode`, `rcptCode`, `rcptMessage`. Runs MAIL FROM and RCPT TO, then RSET: nothing is delivered. |

The run separates two outcomes:

- **The probe could not complete.** Connection refused, a timeout, a malformed reply, a connection dropped mid-conversation, or a certificate that cannot be verified. The run fails.
- **The server answered.** A `554` banner, a `421` after EHLO, a server that does not offer STARTTLS, a `535` login rejection and a `550` recipient refusal are completed conversations. They land in the result as fields your rules grade.

## Configuration

| Field | What it does |
| --- | --- |
| `host`, `port` | Server and port (default 25; use 587 for submission, 465 for implicit TLS). `host` supports `{{ environment.* }}` templates. |
| `security` | `none`, `starttls` (default) or `tls` (implicit TLS). With STARTTLS the capabilities are read again after the upgrade. |
| `ehloName` | Name announced in EHLO (default `checkstack.local`). |
| `username`, `password` | Used by the sign-in item. The password is a secret. |
| `allowInsecureAuth` | Off by default: credentials are never sent over an unencrypted connection. |
| `verifyCertificate`, `trustCheckstackCertificates` | See TLS below. |

```yaml
# A submission server that must offer STARTTLS and accept our login
strategy: healthcheck-smtp.smtp
config:
  host: smtp.example.com
  port: 587
  security: starttls
  username: monitor@example.com
  password: ${{ secrets.SMTP_MONITOR_PASSWORD }}
items:
  - collector: healthcheck-smtp.session
    rules: [{ field: supportsStarttls, operator: isTrue }]
  - collector: healthcheck-smtp.auth
    rules: [{ field: authenticated, operator: isTrue }]
```

## TLS and certificates

The check can verify the server certificate. With **Verify the certificate** on (the default) an untrusted certificate is a handshake that cannot complete, so the run fails at the TLS stage. Turn it off to monitor a server with a self-signed certificate: the certificate is then reported through `certValid`, `certSelfSigned`, `certSubject`, `certIssuer` and `certDaysRemaining`, and your rules decide whether that is healthy. **Trust Checkstack's certificates** adds the certificates from Settings > Outbound network > Trusted certificates to the system roots.

Common TLS fields on the result: `tlsEstablished`, `tlsProtocol`, `certValid`, `certSelfSigned`, `certSubject`, `certIssuer`, `certDaysRemaining`. For example, alert before expiry with `certDaysRemaining greater than 14`.

> [!NOTE]
> If the server does not offer STARTTLS while `security` is `starttls`, the session continues in plain text, `tlsEstablished` is `false` and the sign-in item does not send credentials. Add a rule on `tlsEstablished` to be told.

## Destination guard

Every connection goes through the platform destination guard: the host is resolved, a target in the cloud metadata or link-local ranges is refused, and the connection is pinned to the address that was validated, so a second DNS answer cannot redirect it. Internal addresses stay allowed, because monitoring them is the point.
