---
"@checkstack/backend": patch
"@checkstack/queue-bullmq-backend": patch
"@checkstack/cache-redis-backend": patch
---

The queue and cache settings ask for the Redis password again when you change the host or the port, for the connection test and for saving. The stored password is no longer sent to another server.
