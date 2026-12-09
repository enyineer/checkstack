---
"@checkstack/backend": minor
---

Graceful shutdown on SIGTERM/SIGINT: readiness flips to 503, the server stops accepting connections, in-flight requests drain, plugin shutdown hooks and cleanup handlers run in reverse dependency order, then queue workers, the cache and the database pools close. A second signal or `CHECKSTACK_SHUTDOWN_TIMEOUT_MS` (default 25s) forces exit 1. New optional `CHECKSTACK_SHUTDOWN_READINESS_DELAY_MS`.

State and scale: no new state; every pod drains its own connections and queue workers, and unfinished queue jobs are re-delivered by the queue backend, so a read returns the same answer on every pod.
