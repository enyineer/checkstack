---
title: "POP3 health checks"
description: "Check a mailbox server over POP3: TLS or STLS, sign-in and the message count and size of the maildrop."
---

The POP3 health check plugin (`healthcheck-pop3`) signs in to a POP3 server and reads the maildrop totals. In the health check editor it is the **POP3** type in the email category.

## What it checks

| Item | What it reports |
| --- | --- |
| **POP3 session** (`session`) | `ready`, `authenticated`, `authAttempted`, `authResponse`, `authSkippedReason`, `greeting`, `capabilities`, `supportsStls`, `connectMs`, `loginMs`, `responseTimeMs` and the TLS fields below. |
| **POP3 mailbox** (`mailbox`) | `messages` and `sizeBytes` from STAT. |

A `-ERR` greeting, a refused login, a server without STLS and an empty maildrop (0 messages) are the server's answers: fields to grade. A refused connection, a timeout or a certificate that cannot be verified fails the run.

## Configuration

| Field | What it does |
| --- | --- |
| `host`, `port` | Server and port (default 995). Supports templates. |
| `security` | `tls` (default, port 995), `starttls` (STLS, port 110) or `none`. |
| `username`, `password` | USER and PASS sign-in. The password is a secret. |
| `allowInsecureAuth` | Off by default: credentials are not sent over an unencrypted connection. |

```yaml
strategy: healthcheck-pop3.pop3
config:
  host: pop.example.com
  port: 110
  security: starttls
  username: probe
  password: ${{ secrets.POP3_PROBE_PASSWORD }}
items:
  - collector: healthcheck-pop3.mailbox
    rules: [{ field: messages, operator: lessThan, value: 500 }]
```

## TLS and certificates

The check can verify the server certificate. With **Verify the certificate** on (the default) an untrusted certificate is a handshake that cannot complete, so the run fails at the TLS stage. Turn it off to monitor a server with a self-signed certificate: the certificate is then reported through `certValid`, `certSelfSigned`, `certSubject`, `certIssuer` and `certDaysRemaining`, and your rules decide whether that is healthy. **Trust Checkstack's certificates** adds the certificates from Settings > Outbound network > Trusted certificates to the system roots.

Common TLS fields on the result: `tlsEstablished`, `tlsProtocol`, `certValid`, `certSelfSigned`, `certSubject`, `certIssuer`, `certDaysRemaining`. For example, alert before expiry with `certDaysRemaining greater than 14`.

## Destination guard

Every connection goes through the platform destination guard: the host is resolved, a target in the cloud metadata or link-local ranges is refused, and the connection is pinned to the address that was validated, so a second DNS answer cannot redirect it. Internal addresses stay allowed, because monitoring them is the point.
