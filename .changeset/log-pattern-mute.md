---
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": minor
"@checkstack/logstream-frontend": minor
---

Mute a log pattern from alerting while still storing it.

A muted pattern (mined or user-authored) keeps its raw lines stored and searchable, keeps counting in volume, charts and its own pattern counters, and stays listed with a **Muted** badge. Its lines stop counting toward alerting: the `window-metrics` collector's severity counts and `errorRatePerMinute` (and therefore assertions and anomaly detection on them), error-spike important events, and the error-triggered health fast-path. A mute records who muted it, when, an optional reason and an optional expiry ("mute for 7 days"); it is reversible and forward-only (unmuting restores alerting from that moment; no recorded count is rewritten). Health checks pinned to the exact pattern (`pattern-occurrence`, `pattern-metric`) keep evaluating and alerting; the mute response names them and the UI warns.

- New contract procedure `setPatternMuted` (`manage` on the stream, `idParam: "streamId"`, the same gate as `setPatternHidden`) returning `{ patternId, mute, referencingChecks }`.
- `LogPattern` gains `mute: { mutedAt, mutedBy, reason, until } | null` (active mutes only).
- Patterns tab: mute/unmute action, mute dialog (reason + duration), Muted badge with details.
- AI: `logstream.listPatterns` (read projection) and `logstream.setPatternMuted` (`mutate`, propose/apply).
- Migration `0007` is additive only: nullable `muted_*` columns on `log_patterns` and `muted_count bigint DEFAULT 0` on `log_severity_buckets` / `log_severity_hourly`. No data is rewritten.

BREAKING CHANGES (TypeScript only, no wire break): `LogPattern` has a new required `mute` field, so code that constructs `LogPattern` objects (fakes, fixtures) must add `mute: null`. Inside logstream-backend, `DrainEngine` / `FlushExecutor` gain `setPatternMute`, `DrainClassification` gains `muted`, and `FlushPlan` gains `alertWorstBand`.

State and scale:

1. **Where does the state live?** The mute record is on the `log_patterns` row (Postgres). The alerting exclusion is the `muted_count` column of the shared severity bucket tables, tallied at ingest. Each pod's Drain engine holds a pod-local copy of the active mutes (seeded from `log_patterns` at hydration, updated by the `logstream.patterns.changed` broadcast), used only to classify lines; it is never read as the source of truth.
2. **Does a read return the same answer on every pod?** Yes. `LogPattern.mute` and every alerting read (`count - muted_count`) resolve from shared tables. Expiry is evaluated against the clock at read/classify time, so it needs no cross-pod event. A pod that misses a broadcast classifies a few lines with the stale mute state until its next hydration, the same at-least-once convergence the existing hide toggle uses; the durable row wins.
3. **Is anything duplicated?** Only the per-pod engine copy described above (bookkeeping for classification, same pattern as hidden ids). `muted_count` is not derivable after the fact (which lines were muted at ingest is not recoverable), so it is stored, not recomputed.
