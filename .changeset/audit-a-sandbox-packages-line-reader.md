---
"@checkstack/net-probe-utils": minor
"@checkstack/healthcheck-smtp-backend": patch
"@checkstack/healthcheck-pop3-backend": patch
"@checkstack/healthcheck-tcp-backend": patch
---

SMTP, POP3 and TCP banner checks limit how much a server may send. An SMTP or POP3 answer that is larger than 1 MB, has more than 1,000 lines or does not end within the timeout fails the check as a connection problem. A TCP banner check keeps the first 1 MB of the banner and then closes the connection.

For plugin authors: `SocketLineReader` limits the data it holds, and its new `readReply({ timeoutMs, isLast })` reads one multi-line answer with one timeout for the whole answer.
