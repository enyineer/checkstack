---
"@checkstack/logstream-backend": patch
---

Shutting down no longer logs the ingest workers as crashed or respawns them: a worker that exits while the pool is stopping is ending as asked.
