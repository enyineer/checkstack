---
"@checkstack/tracestream-backend": patch
---

Fix the hourly tracestream hot sweep looping forever and starving the job queue.

The sweep selected unretained traces from `trace_summaries` and deleted only their spans. Summaries are kept longer than spans on purpose, so once a stream had a full batch (1,000) of aged unretained traces, every pass selected the same ids again and the job never finished. Each hourly run took one more queue worker slot until none were left, and every other background job (health checks, silence detection, polls) piled up as pending.

`trace_summaries` gains a nullable `spans_swept_at` column (with a partial index on unswept, unretained rows). The sweep now marks each batch as swept, so it always makes progress and later runs skip traces it already handled. A late span for an already-swept trace clears the marker, so that span gets swept too. On the first run after upgrading, existing aged traces are swept once and marked.

State and scale: the swept marker lives in Postgres (`trace_summaries.spans_swept_at`), so every pod reads the same value, and it is the only record of whether a trace's spans have been swept.
