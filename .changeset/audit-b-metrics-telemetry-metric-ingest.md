---
"@checkstack/ingest-utils": minor
"@checkstack/metricstream-common": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
---

One bad metric value no longer costs other data.

- A value that is not a finite number is rejected, and a metric that already stored one shows its charts again without the affected minutes.
- OTLP points marked as "no recorded value" are left out. They were read as 0, which looked like a counter restart.
- Text the database cannot store is cleaned up on arrival. Should a write still fail, only the refused datapoints are dropped. A failure that passes is retried, and what is lost is counted on the stream.
- Instances that write the same series at the same time no longer block each other, and an error in the ingest loop no longer stops the process.

`@checkstack/ingest-utils` exports `storableText`, `storableKey`, `storableRecord` and `writeBatch`. `createFlushLoop` takes `onError`, and `flushNow` no longer rejects.
