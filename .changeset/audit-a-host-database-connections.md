---
"@checkstack/backend": patch
"@checkstack/auth-backend": patch
"@checkstack/voice-speech-prefetch": patch
---

Checkstack now works in UTC on every database connection. On a PostgreSQL server with another time zone, stored times were off by the server's offset: checks could pause after a restart, new runs were missing from history, and limits counted the wrong window. Times stored before this version are not rewritten.

Losing a database connection, for example when PostgreSQL restarts, no longer ends the process. The work in progress fails and the next query uses a new connection.
