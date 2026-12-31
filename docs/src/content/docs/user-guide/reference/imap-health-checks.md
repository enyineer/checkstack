---
title: "IMAP health checks"
description: "Check a mailbox server over IMAP: TLS or STARTTLS, sign-in and the message count or matching messages of a mailbox."
---

The IMAP health check plugin (`healthcheck-imap`) signs in to a mailbox server and reads a mailbox. In the health check editor it is the **IMAP** type in the email category.

## What it checks

| Item | What it reports |
| --- | --- |
| **IMAP session** (`session`) | `ready`, `authenticated`, `authAttempted`, `authResponse`, `authSkippedReason`, `greeting`, `capabilities`, `supportsStarttls`, `connectMs`, `loginMs`, `responseTimeMs` and the TLS fields below. |
| **IMAP mailbox** (`mailbox`) | `mailboxExists`, `messages`, `unseen`, and with filters `matchingCount` and `newestMatchAgeSeconds`. |

A refused login, a missing mailbox, an empty mailbox and zero matching messages are the server's answers, so they are fields to grade, never errors. A refused connection, a timeout, a dropped connection or a certificate that cannot be verified fails the run.

## Configuration

| Field | What it does |
| --- | --- |
| `host`, `port` | Server and port (default 993). Supports templates. |
| `security` | `tls` (default, port 993), `starttls` (port 143) or `none`. With `starttls` the upgrade is required: a server that does not offer it is reported (`supportsStarttls` is `false`) and no credentials are sent. |
| `username`, `password` | Sign-in. The password is a secret. Without them only the connection is checked. |
| `allowInsecureAuth` | Off by default: credentials are not sent over an unencrypted connection. |

Mailbox item settings: `mailbox` (default `INBOX`), `from` and `subject` (contains), `unseenOnly`, `maxAgeMinutes`. Use them to alert when an expected mail did not arrive, for example a nightly backup report: set `subject` to the report title, `maxAgeMinutes` to 1500 and add the rule `matchingCount greater than 0`.

```yaml
strategy: healthcheck-imap.imap
config:
  host: imap.example.com
  security: tls
  username: backups@example.com
  password: ${{ secrets.BACKUP_MAILBOX_PASSWORD }}
items:
  - collector: healthcheck-imap.mailbox
    config: { subject: "Nightly backup OK", maxAgeMinutes: 1500 }
    rules: [{ field: matchingCount, operator: greaterThan, value: 0 }]
```

## TLS and certificates

The check can verify the server certificate. With **Verify the certificate** on (the default) an untrusted certificate is a handshake that cannot complete, so the run fails at the TLS stage. Turn it off to monitor a server with a self-signed certificate: the certificate is then reported through `certValid`, `certSelfSigned`, `certSubject`, `certIssuer` and `certDaysRemaining`, and your rules decide whether that is healthy. **Trust Checkstack's certificates** adds the certificates from Settings > Outbound network > Trusted certificates to the system roots.

Common TLS fields on the result: `tlsEstablished`, `tlsProtocol`, `certValid`, `certSelfSigned`, `certSubject`, `certIssuer`, `certDaysRemaining`. For example, alert before expiry with `certDaysRemaining greater than 14`.

## Destination guard

Every connection goes through the platform destination guard: the host is resolved, a target in the cloud metadata or link-local ranges is refused, and the connection is pinned to the address that was validated, so a second DNS answer cannot redirect it. Internal addresses stay allowed, because monitoring them is the point.
