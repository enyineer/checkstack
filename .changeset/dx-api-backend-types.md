---
"@checkstack/backend-api": major
---

`createTDigest` and the platform metrics are declared with Checkstack's own types, so a new major of `tdigest` or `@opentelemetry/api` does not break a plugin.

BREAKING CHANGES:

- `createTDigest()` and `deserializeTDigest()` return a `TDigestSketch` with `push`, `percentile` and `toArray`; the other methods of the library are gone.
- The meter helpers return `PlatformMeter`, `MetricCounter` and `MetricHistogram` instead of OpenTelemetry's types.
