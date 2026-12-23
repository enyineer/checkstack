---
"@checkstack/backend-api": major
"@checkstack/backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/queue-memory-backend": patch
---

`createTDigest` and the platform metrics are declared with Checkstack's own types, so a new major of `tdigest` or `@opentelemetry/api` does not break a plugin.

BREAKING CHANGES:

- `createTDigest()` and `deserializeTDigest()` return a `TDigestSketch` with `push`, `percentile` and `toArray`; the other methods of the library are gone.
- `getPlatformMeter()` and the instruments it creates are `PlatformMeter`, `MetricCounter` and `MetricHistogram` instead of OpenTelemetry's types, and every call takes one object: `createCounter({ name, description, unit })`, `counter.add({ value, attributes })` and `histogram.record({ value, attributes })`.
