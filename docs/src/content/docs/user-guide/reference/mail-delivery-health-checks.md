---
title: "Mail delivery health checks"
description: "Send a probe mail over SMTP and measure how long it takes to arrive in an IMAP mailbox."
---

The mail delivery health check plugin (`healthcheck-mail-roundtrip`) answers the question "does mail actually arrive": it sends a probe mail through one server and waits for it in a mailbox. In the health check editor it is the **Mail delivery** type in the email category.

## What it checks

One item, **Mail delivery** (`delivery`), reports `delivered`, `accepted`, `smtpCode`, `smtpMessage`, `receiveLoginOk`, `sendMs` and `deliveryMs` (from the start of the send until the mail is found).

The sending server refusing the message (`550`) or the login (`535`), the mailbox refusing the login and a mail that does not arrive within `maxWaitMs` are completed results: `accepted`, `receiveLoginOk` and `delivered` say what happened. Only an unreachable server, a timeout or an unverifiable certificate fails the run.

## Configuration

| Field | What it does |
| --- | --- |
| `smtpHost`, `smtpPort`, `smtpSecurity`, `smtpUsername`, `smtpPassword` | The sending server (default port 587 with STARTTLS). |
| `from`, `to` | Sender and recipient of the probe. The recipient must land in the mailbox below. |
| `imapHost`, `imapPort`, `imapSecurity`, `imapUsername`, `imapPassword`, `mailbox` | The receiving mailbox (default port 993, `INBOX`). |
| `timeout` | How long the whole run may take: sending, signing in and waiting (default 120000). |
| `allowInsecureAuth` | Off by default: passwords are not sent over an unencrypted connection. |

Item settings: `subjectPrefix` (a unique token is added per run), `maxWaitMs` (default 60000), `pollIntervalMs` and `deleteProbe` (removes the probe from the mailbox).

> [!IMPORTANT]
> Keep `timeout` above `maxWaitMs` plus the time to send and sign in. A shorter `timeout` ends the wait early: a mail that arrives before it is still measured, but a mail that has not arrived by then fails the run with an error instead of `delivered: false`, because the configured wait was not over.

```yaml
strategy: healthcheck-mail-roundtrip.mail-roundtrip
config:
  smtpHost: smtp.example.com
  smtpUsername: probe@example.com
  smtpPassword: ${{ secrets.PROBE_SMTP_PASSWORD }}
  from: probe@example.com
  to: inbox@example.net
  imapHost: imap.example.net
  imapUsername: inbox@example.net
  imapPassword: ${{ secrets.PROBE_IMAP_PASSWORD }}
items:
  - collector: healthcheck-mail-roundtrip.delivery
    rules: [{ field: delivered, operator: isTrue }, { field: deliveryMs, operator: lessThan, value: 30000 }]
```

## Destination guard

Every connection goes through the platform destination guard: the host is resolved, a target in the cloud metadata or link-local ranges is refused, and the connection is pinned to the address that was validated, so a second DNS answer cannot redirect it. Internal addresses stay allowed, because monitoring them is the point.
