---
"@checkstack/tracestream-backend": patch
---

Fix `listServices` failing with a 500 "Output validation failed" for every trace stream that has at least one span (the trace stream page and the `tracestream_listServices` AI/MCP tool). The `max(last_seen_at)` aggregate was a raw `sql` expression, which Drizzle does not map, so Postgres returned a string that the contract's `z.date()` rejected. It is now decoded with the column's own mapper. A new router-level integration test ingests a real span and reads it back through output validation.
