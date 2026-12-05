---
"@checkstack/backend": patch
---

Startup failures now log the real reason instead of only a wrapper message. When Checkstack Core init fails, the log shows the full `Caused by:` chain (including the per-address errors of an otherwise empty `AggregateError`, e.g. `localhost` refusing on both `::1` and `127.0.0.1`) plus a `Hint:` for common misconfigurations: unreachable or unresolvable database host, wrong credentials, missing database, missing privileges, too many connections, connection timeouts and SSL mismatches. The `DATABASE_URL` is shown with its password masked, and the HTTP 503 body still only carries the top-level message. A missing `DATABASE_URL` now also explains the expected format.
