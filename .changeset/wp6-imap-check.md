---
"@checkstack/healthcheck-imap-backend": minor
---

New IMAP health check (`imapflow`): implicit TLS or STARTTLS, sign-in, greeting and capabilities, plus a mailbox item with message and unread counts and filters (sender, subject, age) reporting `matchingCount` and `newestMatchAgeSeconds`. A refused login, a missing mailbox and zero matches are metrics; STARTTLS is required, never silently downgraded.
