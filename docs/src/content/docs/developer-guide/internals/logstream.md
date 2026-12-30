---
title: Log streams backend
description: Architecture of the log-stream ingestion pipeline, Drain pattern engine, health integration, retention jobs, and RLAC model.
---

This page is for people who change the logstream plugin. To send logs into a stream from a plugin, read [Telemetry sources](/checkstack/developer-guide/backend/telemetry-sources/).

The log-stream plugin ingests high-volume logs, aggregates them into per-minute counters, groups lines into Drain patterns, keeps a capped sample of raw lines, and exposes each stream as a health-check strategy. It lives in three packages: `logstream-common` (contracts, schemas, access rules, severity and token helpers), `logstream-backend` (ingestion, storage, Drain, health, API), and `logstream-frontend`. This page documents the backend design and the invariants that keep it correct under horizontal scale.

The controlling design decision is that health is never evaluated per line. Ingestion is event-driven and cheap; health evaluation is a periodic read of pre-aggregated counters that emits one ordinary health-check run per tick, so the existing assertion, status, anomaly, incident, and status-page pipeline works unchanged. For the user-facing model see [Log streams](/checkstack/user-guide/concepts/log-streams/).

## Package layout

The backend plugin is thin orchestration (`src/index.ts`): it builds the shared storage, important-event recorder, and Drain engine, then hands each area its setup function.

- `src/storage/` builds the batch-insert, bucket-upsert, activity-touch, and windowed-read helpers used by ingest, health, and the API.
- `src/drain/` is the pattern engine (masking, the fixed-depth parse tree, persistence sync).
- `src/ingest/` owns the raw HTTP handlers, token auth, the per-pod buffer and flush worker, and the syslog listener source type.
- `src/health/` registers the strategy and collectors, the fast-path hook, the silence detector, and the retention/rollup jobs.
- `src/api/` is the oRPC router and service (stream CRUD, viewer reads) plus the ingest-token-cache convention. Ingest tokens are not a logstream resource: they are platform-minted [push-source](/checkstack/developer-guide/backend/telemetry-sources/#push-sources) tokens.

## Ingestion pipeline

### Endpoints

Raw handlers are registered with `rpc.registerHttpHandler({ handler, path })` and mount at `/api/logstream{path}`:

- `POST /api/logstream/v1/logs` accepts OTLP `ExportLogsServiceRequest` as `application/json` or `application/x-protobuf`, optionally gzipped, and replies with an `ExportLogsServiceResponse` in the same content type, carrying `partialSuccess` when some records were dropped.
- `POST /api/logstream/ingest` accepts native `application/x-ndjson` (one JSON object per line) or `application/json` (a bare array, a `{ logs: [...] }` envelope, or a single object), optionally gzipped, and replies `202` with `accepted` and `rejected` counts.

Both read the body through a size-capped reader (`src/ingest/http/body.ts`) that enforces a 10 MB compressed cap and, for gzip, a 50 MB inflated cap via `zlib`'s `maxOutputLength` so a decompression bomb is refused before exhausting memory. Oversize yields `413`, a wholly-unparseable body yields `400`, buffer saturation or a soft rate-limit breach yields `429` with `Retry-After`.

Syslog is the `logstream.syslog` [telemetry listener source type](/checkstack/developer-guide/backend/telemetry-sources/#listener-sources) (`src/ingest/syslog/source-type.ts`): an operator creates a syslog source, configures its `port`, `host`, `maxConnections`, and optional `tls: { certPath, keyPath }`, and binds it to one log stream. The platform's pod-local listener manager starts one `Bun.listen` TCP socket (TLS when cert and key paths are set) per enabled instance on every pod, frames RFC 5424 by octet-counting or LF, and emits each parsed line to the bound stream through the telemetry sink. The instance BINDING is the authorization and routing, so the core listener does NO per-message token handling - there is no `checkstack@50501` structured-data element or `@ckls_...@ ` prefix on this path. A shared-port bind that loses the race on a non-default pod records `EADDRINUSE` as the instance's `lastError` rather than crashing boot.

> [!NOTE]
> The satellite syslog receiver is a separate path that KEEPS the in-message `ckls_` token protocol, because it forwards to the core's stream-token-authorized push endpoint rather than binding directly to a stream. Only the core listener source type drops the token. See [satellite telemetry](/checkstack/developer-guide/backend/satellite-telemetry/).

### Auth

The ingest handlers have no RBAC principal. The source token is the authorization, scoped to ingest for exactly the stream its push source is bound to. `extractIngestToken` pulls a `ckls_`-shaped token from the `Authorization: Bearer` or `X-Checkstack-Token` header, and the authenticator hashes it with sha256 and looks the hash up. The lookup is the PLATFORM's push-token verifier (`createPushTokenLookup({ verifier, sourceTypeId: "logstream.push", signal: "logs" })`), so logstream owns no token storage; the hash lives on `telemetry_sources.push_token_hash`. Verdicts are cached in the shared plugin-scoped cache under `ingest-token:<sha256hex>` (see [Token cache convention](#token-cache-convention)), so the hot path does no per-request database work. There is no bcrypt on this path. Push activity is stamped with the platform's throttled `recordPushSeen` (`lastRunAt`, at most once per source per pod per minute), never per request.

### Buffer and flush

Normalized lines are admitted into a bounded per-pod buffer (line and byte capped). A flush runs every 500 ms, or immediately when the buffer reaches 1,000 lines. Each flush drains the buffer per stream and, for each stream, does exactly one `withScopedTransaction`:

1. Classify every line through the Drain engine to a `patternId` (with its wildcard values), and queue any new or refined pattern rows. Severity pattern overrides from the stream's severity rules are applied here, before anything downstream sees the band.
2. Fold per-minute severity, pattern, and pattern-variable deltas in memory, then upsert them with `INSERT ... ON CONFLICT DO UPDATE` accumulation (a few rows, never per line). Numeric wildcard values fold into per-`(pattern, variable, minute)` count/sum/min/max buckets that back the pattern-metric collector.
3. Select which raw lines to persist (the sampler; see below), apply the stream's optional trace-extraction rules to kept lines that don't already carry a trace/span id (`config.traceExtraction` - attribute paths, then a capture-group body regex; see [trace correlation](/checkstack/developer-guide/backend/trace-correlation/)), and insert them in one multi-row statement, chunked.
4. Touch the one-row-per-stream activity record.

Sample lines (a pattern's `sampleBody` and the line on an important event) are redacted before they are stored. A one-time upgrade step redacts the ones already stored.

A flush writes only for streams that still exist, and `deleteStream` removes every row the stream owns. A daily sweep and a one-time upgrade step remove rows whose stream is gone.

The flush is split so a failed write can be retried without re-running the non-idempotent Drain classification: `prepareFlush` mutates the engine exactly once and produces a plan; `writeFlush` applies the plan in one transaction and is safe to retry. The classify loop yields to the event loop periodically so even a full-buffer flush cannot stall the pod. On a first write failure the flush retries once after a short backoff; on a second failure it drops the batch, increments a dropped counter, and logs, but never crashes the ingest path and never holds more than one in-flight flush. Error-spike detection runs after commit in its own read.

### Worker offload

The offloadable flush stage (Drain classification, severity pattern overrides, sampling selection, and the per-minute folds) runs behind a `FlushExecutor` seam with two implementations: in-process, and a pool of Bun workers sharded by stream id so each stream's Drain tree lives in exactly one worker. `CHECKSTACK_LOGSTREAM_INGEST_WORKERS` sets the pool size (default 1; 0 forces in-process). Parsing, auth, rate limiting, backpressure, and every database write stay on the main thread - the synchronous accepted/rejected response contract and shed-at-the-door budgets are unchanged, and workers hold no database connections (pattern hydration round-trips through the main thread, bounded per stream).

A crashed worker is respawned and its streams re-hydrate lazily; in-flight work is dropped and counted (the same bounded-loss class as a failed write). Repeated crashes mark the slot dead and route its streams to the in-process fallback. Executor-held protection state is treated as ephemeral: the pool bumps a per-slot protection epoch on every crash, and the pipeline re-pushes the healthcheck-referenced protected set on the next flush, so a respawn can never silently disarm pattern protection.

Important events (`new_pattern`, `spike`), the health fast-path hook, and a debounced `LOGSTREAM_ACTIVITY` signal (at most one broadcast per stream every 2 seconds) all fire only after the transaction commits.

### Raw-line sampling

Aggregates carry full volume; raw `log_events` rows are a capped sample selected by `src/ingest/sampler.ts`:

- `warn` and above is always kept.
- `info`, `debug`, and `trace` keep the first 3 lines per `(pattern, minute)` plus a random sample at the stream's `infoSampleRate`.
- A per-stream `maxRawPerMinute` cap bounds kept rows; sampled overflow is dropped and counted (`warn`-and-above is never dropped).

The sampler's per-minute counters span the roughly 120 flushes in a minute, so it is stateful and pod-local; old minutes are pruned to bound memory.

### Responsiveness load guard

`src/ingest/load-guard.it.test.ts` is an integration guard that hammers the real end-to-end ingest path (native handler, auth, parse/normalize, buffer, flush worker, storage) against real Postgres and asserts that high ingest volume does not degrade the rest of the application. It runs ONLY in the load-testing lane (`CHECKSTACK_LOAD_TESTS=1` on top of `CHECKSTACK_IT=1`), in its own throwaway schema, and takes about 15 seconds. It saturates the machine by design, so it stays out of `bun run test` and the main integration step; the CI `integration` job runs it in a step of its own, and `bun run test:load` runs it locally when you chase a performance regression.

The guard has two deliberately separated phases:

- **Phase A, responsiveness under sustained absorbable load.** Producers are paced to a genuinely high but sustainable rate (about 10,000 lines per second, well above the 3,000 to 5,000 floor) that the pipeline fully accepts. It asserts a tight event-loop p95 delay (`monitorEventLoopDelay`, bound 150 ms; healthy is low-tens of ms) and a fast control-path probe.
- **Phase B, backpressure under an overload burst.** Producers then hammer as fast as the process allows for a short burst, far above the drain rate. It asserts that overload is shed as `429`s, that every offered line is accounted for (`accepted + rejected == offered`), and that RSS growth stays bounded, never asserting the tight event-loop bound here.

Throughout both phases a concurrent probe issues a non-ingest read (`getStream`) on the same database pool and asserts its p95 latency and zero failures. The probe is the direct proxy for "does the rest of the app degrade". After the load stops, a final flush is drained and the guard asserts integrity: the persisted severity-bucket total equals the accepted line count (no accepted data lost), and the stream activity row was updated.

The two phases exist because shedding and a calm event loop are in tension: shedding requires a full write buffer, and a flush of a full buffer classifies up to the buffer cap (20,000 lines) synchronously in `prepareFlush`, so the overload regime intrinsically shows a higher event-loop delay (measured around 270 ms p95 under an in-process firehose) even though the control-path probe stays fast. This is a characteristic of the current whole-buffer synchronous flush, not a regression; if the loop must stay calm even under shed-level overload, the lever is chunking or yielding the flush classification loop.

Run it locally against the dev-compose Postgres:

```bash
docker compose -f docker-compose-dev.yml up -d postgres redis
bun run test:load
# quicker local pass with a shorter Phase A window:
CHECKSTACK_IT_LOAD_MS=3000 bun run test:load
```

## State and scale

The platform runs as N pods sharing one database. Three questions decide whether that is safe:

1. **Where does the current state live?** All durable state is in the plugin's Postgres tables: severity and pattern buckets (minute and hourly), raw `log_events`, `log_patterns`, `log_important_events`, and the one-row-per-stream `log_stream_activity`. The in-memory structures (the write buffer, the raw sampler's per-minute counters, the rate limiter, the token-use tracker, the per-pod ingest counters, and the Drain parse tree) are short-lived pod-local bookkeeping and a write buffer, never a queryable source of truth.

2. **Does a read return the same answer on every pod?** Yes. Every health, chart, and viewer read resolves from the shared buckets and tables, so it is identical on every pod. Each pod flushes only its own intake into those shared tables. The only pod-local values ever surfaced are the approximate ingest counters on the overview page, which are explicitly labeled per-pod and approximate; the durable rates come from the buckets.

3. **Is anything duplicated?** The Drain tree is duplicated per pod by design (throughput), but it is not a source of truth: templates persist to `log_patterns`, and because a new cluster's id is a pure hash of `(streamId, birth template)`, independently-built trees that see the same first line converge on identical ids in Postgres. Near-duplicate clusters across pods (born from different lines, generalized to the same template) are accepted v1 slack; re-hydration folds them.

## Drain engine

The engine (`src/drain/`) implements Drain (fixed-depth parse tree) tuned for streaming.

Before a line enters the tree, `maskAndTokenize` masks variable substrings to a single wildcard class `<*>` and splits on whitespace. Masking rules run broad-to-narrow (quoted strings, URLs, emails, secrets, UUIDs, ISO timestamps, IPv6, IPv4, generated random ids, hex runs of 4+ that contain a digit, then plain numbers) so a match cannot be re-split by a later rule, and the token count is capped to bound similarity scoring. The number rule only fires after a non-alphanumeric separator (`key=42`, `db-9`): a digit run attached to a preceding letter (`S3`, `utf8`, `sha256`, `TLSv1.2`) is part of the identifier and stays literal - a letter-attached token that genuinely varies is still generalized by the tree's own clustering. Quoted strings are masked unless the value is identifier-like (no whitespace; `.`/`:`/`/`/`-`-separated parts that each start with a letter, at most 64 chars): such a value is consumed by the rule but left literal, so later rules still mask any id inside it. The random-id rule masks runs of 20+ word characters in which digits and letters alternate at least twice (Prisma cuid/cuid2, nanoid-style keys), also behind a separator (`party:<id>` keeps `party:`).

Only part of the body is mined, per the stream's `patternMiningScope` config: `firstLine` (the default) mines the first non-blank line, falling back to the full body when that line is only an opening bracket; `fullBody` mines everything. `selectMiningText` implements this and is shared by ingest and the `maskLine` / `testPattern` previews. The pattern's `sampleBody` is always the full body.

A cluster's template joins its tokens with wildcards where lines differ. Its pattern id is fixed at birth as `sha256(streamId + " " + template)` of its FIRST template and never changes, even when refinement generalizes the template.

The parse tree is per-pod and in-memory for throughput. On a stream's first line after boot the engine hydrates that stream's tree from `log_patterns` (concurrent first-lines await a single load, bounded to the most recently seen rows), and new or refined pattern rows accumulate as deltas that `prepareFlush` drains and the flush transaction upserts via `storage.upsertPatterns`. Because a birth id is deterministic, per-pod trees need no cross-pod coordination to converge. Hydration seeds each cluster with its persisted row id. Template refinement keeps the cluster's id, so the existing `log_patterns` row is upserted in place with the generalized template, and its counts, buckets, mutes, hides, severity overrides and health-check references stay attached. (The id used to be re-derived from the refined template, which orphaned the pre-refinement row.) A refinement that makes the template cover a sibling non-protected cluster folds that sibling away, and hydration skips (or replaces) a non-protected row that another resident row subsumes, so a legacy orphan stops winning exact matches. Classification also returns the raw value at each wildcard position of the matched template; the flush folds the numeric ones into the pattern-variable buckets.

### Custom and protected patterns

User-authored patterns (`origin: 'user'`, capped per stream) are installed as protected clusters: they match first within their leaf by exact wildcard-aware comparison, are never similarity-matched or template-refined, and are never evicted. Authoring one on any pod reaches every other pod through the `logstream.patterns.changed` broadcast (an internal, backend-only hook between the API and ingest areas), with hydration as the convergence backstop. Creating a template that already exists as a mined pattern promotes the existing row in place, keeping its id and history.

### Hidden patterns

A pattern (mined or user) can be marked `hidden` (`setPatternHidden`, manage-gated). Hiding is a per-identity display + raw-persistence toggle: the engine keeps a per-stream set of hidden pattern ids (seeded from the `hidden` column at hydration, updated live via the same `logstream.patterns.changed` broadcast with `action: "hidden-changed"`, proxied through the flush executor into worker-hosted trees), and `classify` flags matched lines. `prepareFlush` then skips the flagged lines' raw `log_events` persistence - even for `warn`+ - while every aggregate fold (severity, pattern and variable buckets, worst band, spike detection, health fast-path) counts them unchanged, so hiding never falsifies volume or breaks a health check pinned to the pattern. The Patterns tab calls this **Stop storing** and **Store again**. Hidden patterns are excluded from `listPatterns` by default (`includeHidden: true` is the Patterns tab's management view) and from the overview's top patterns. Ids are stable through refinement, so a hidden pattern stays hidden when its template generalizes.

### Muted patterns

A pattern (mined or user) can be muted for alerting (`setPatternMuted`, manage-gated with `by: "id"`, `idParam: "streamId"`, the same gate as hiding). Muting is the inverse trade-off of hiding: raw lines are stored as usual, but the lines stop counting toward alerting. The mute record lives on the `log_patterns` row (`muted_at`, `muted_by` as an `Actor`, `muted_reason`, `muted_until`); a mute is ACTIVE while `muted_until` is null or in the future, so an expiry needs no job or event. `LogPattern.mute` reports only an active mute (`null` otherwise).

- **Propagation** mirrors hiding: the engine keeps a per-stream `patternId -> untilMs` map, seeded from the mute columns at hydration and updated live by the `logstream.patterns.changed` broadcast with `action: "muted-changed"` (proxied through the flush executor into worker-hosted trees, message `set-pattern-mute`). `classify` sets `muted` when the matched pattern's mute is active on the server clock.
- **Fold**: `prepareFlush` counts a muted line in every aggregate (severity, pattern and variable buckets, raw sampling) and ALSO tallies it into the severity buckets' `muted_count` column (minute and hourly; the rollup carries it). Muted lines are excluded from `errorDelta`, `affectedErrorMinutes` and `alertWorstBand`, so they trigger neither spike detection nor the health fast-path. `worstBand` (all lines) stays the live activity signal.
- **Reads**: `sumSeverityBands({ excludeMuted: true })` returns `count - muted_count` per band. The `window-metrics` reader and spike detection use it; volume reads (overview, charts, `getSeverityBuckets`) keep counting every line. Anomaly detection learns from the window-metrics run results, so it inherits the exclusion.
- **Forward-only**: muting rewrites no existing bucket row. Lines are tallied as muted at ingest time, so unmuting restores alerting from that moment on, and a migration adding the columns (`DEFAULT 0` / nullable) needs no backfill.
- **Pinned checks**: the `pattern-occurrence` and `pattern-metric` collectors read the pattern buckets, which keep counting muted lines, so a check pinned to the exact pattern keeps evaluating and alerting. Suppressing only its notifications would need a new cross-plugin contract with healthcheck-backend, and a status that silently ignores its own data would mislead SLOs and automations. Instead `setPatternMuted` returns `referencingChecks` (the names of checks referencing the pattern, best effort) and the UI warns with them.

AI: the plugin contributes a `log-pattern-alerts` guidance section (`src/ai/guidance.ts`, gated on `logstream.createPattern` / `healthcheck.propose`) that walks an agent through `maskLine` -> `testPattern` -> `createPattern` -> `healthcheck.propose` for a message that has not occurred yet. `logstream.listPatterns` (read projection of `listPatterns`, lean shape with the flattened mute) and `logstream.setPatternMuted` (hand-authored `mutate` tool through propose/apply; takes a relative `muteForHours` that `execute` converts to an absolute `until` on the server clock, and calls the real procedure through the user-scoped client).

Protection extends to any pattern referenced by a health check, mined or user-authored: the health integration resolves the referenced set (cached, via `HealthCheckApi`), the pipeline pushes it into the engine per stream, retention excludes those ids from the stale-pattern sweep, and `deletePattern` refuses while a reference exists. Both eviction layers respect protection; under global memory pressure a protected-holding stream sheds its non-protected clusters while the protected core stays resident (evicted mined clusters re-mine safely because the id derivation is deterministic; user clusters re-hydrate from their durable rows). The API-side dry-run matcher (`testPattern`) and the classifier share one matcher module, so a preview can never disagree with ingestion.

## Health integration

### Strategy

`LogStreamHealthStrategy` registers as `logstream.logstream` ("Log stream", category Observability) via `healthCheckStrategyExtensionPoint`. It probes nothing. `createClient` validates the config, resolves the stream (a cheap existence check), and returns a read handle over the storage helpers. The single failure mode is a config error: if the referenced stream was deleted, `createClient` throws, which the executor treats as a connection failure and short-circuits to unhealthy before assertions run. This is the only correct use of a thrown error here, per the [collector rule](/checkstack/developer-guide/backend/healthchecks/collectors/): a missing target is a transport failure, but a zero count or a silent stream is a metric.

### Collectors

Three collectors register via `healthCheckCollectorExtensionPoint`, scoped to the strategy:

- **`window-metrics`** reads severity and pattern aggregates over a window and exposes `totalCount`, `fatalCount`, `errorCount`, `warnCount`, `infoCount`, `debugCount`, `errorRatePerMinute`, `secondsSinceLastLog`, `newPatternCount`, and `distinctPatternCount`, all numeric, chart-annotated, and assertable. The severity counts and error rate exclude lines of [muted patterns](#muted-patterns). `error` and `fatal` counts and the error rate opt into anomaly detection (lower-is-better); volume-dependent counts stay chart-only.
- **`pattern-occurrence`** counts one chosen pattern over the window and exposes `occurrenceCount` and `minutesSinceLastSeen`. The pattern may be one that has never occurred: a user pattern (`createPattern`) has a `log_patterns` row from creation (`lastSeenAt` = creation time, no buckets), so the check reads `occurrenceCount: 0` until the first match. The editor's pattern picker lists user patterns first and labels a never-matched one "(custom, not seen yet)". To alert on such a message, assert `occurrenceCount equals 0` (assertions are health conditions).
- **`pattern-metric`** aggregates the numeric values at one wildcard position of one pattern and exposes `avgValue`, `minValue`, `maxValue`, and `sampleCount`. A zero-sample window reports zeros with `sampleCount: 0` (pair value assertions with a `sampleCount` assertion); anomaly detection is disabled on the value fields because their domain is arbitrary. Only STANDALONE `<*>` tokens are variables: a wildcard embedded inside a token (`db-<*>`, produced by in-token masking) keeps its static text and its value is never extracted, so it has no `varIndex` and cannot be aggregated. `listPatternVariables` numbers the standalone positions 0-based left to right, returns a template context snippet per position (so the editor can show WHICH `<*>` a variable is), and reports the summary window it covered (`summaryWindowSeconds`); the editor renders "no samples in the last <window>" for a position whose numeric buckets are older than that window.

One alert per pattern: the collector's `checkDuplicate` counts the existing `pattern-occurrence` checks that watch the same stream and pattern (read with the trusted client, so a team-scoped creator cannot create a second alert they cannot see) and reports "An alert for this pattern already exists" at `patternId`. `listPatternAlerts({ streamId, patternId })` lists the alerts a pattern already has for the UI, as the CALLER (a caller-scoped healthcheck read), so it returns only the checks the caller may open and never leaks a name; the lookup is a server query, not a browser-side filter over the readable checks. The dialog "Alert when this pattern appears" shows and links the existing alert instead of the create form, and its bell is offered only to a caller who may create a health check and manage at least one system.

The window defaults to the check interval and is floored to whole minutes with a one-minute minimum; counts cover the complete minutes plus the in-progress minute, so a burst is visible to the fast-path immediately while rate denominators stay anchored to complete minutes (`src/health/window.ts`). `secondsSinceLastLog` falls back to seconds-since-stream-creation for a never-received stream rather than emitting a sentinel, so an absence assertion is meaningful from creation. Any read rejection propagates as a transport failure; zero rows are a metric.

Absence is expressed as an assertion on `secondsSinceLastLog` (for example, less than 600), not as a distinct collector mode.

### Fast-path

`createFastPath` builds the `onIngestFlush` hook the pipeline calls post-commit. When a flush's worst band is `error` or worse, it resolves the enabled assignments of the enabled logstream configurations that reference the stream and enqueues a one-off evaluation for each. Discovery uses the sanctioned domain-to-common RPC path (`HealthCheckApi`), cached 60 seconds per stream. The payload mirrors healthcheck-backend's one-off run shape, and the runs are enqueued directly onto the shared `health-checks` queue (the queue is a single global BullMQ queue, not plugin-namespaced). The debounce is the job id: `logstream-fast:{configId}:{systemId}:{floor(now / 15s)}`, so every flush in the same 15-second bucket collapses to one enqueued evaluation per assignment.

The queue name and payload shape are re-declared in `src/health/constants.ts` on purpose: importing `healthcheck-backend` would violate the domain-to-domain dependency rule, so the small shared contract is mirrored and guarded by the fast-path integration test.

### Maintenance jobs

The plugin registers three recurring jobs with `env.registerJob`. The platform runs each pass once per cluster:

- **Silence** (every 60 s) records `silence` and `silence_recovered` important events only. Health for absence is already handled by assertions on `secondsSinceLastLog`; this pass only maintains the viewer timeline, deduped via the activity row's `silenceEventAt` marker (silent after 15 minutes with no lines).
- **Rollup** (hourly) folds minute buckets past `minuteRetentionHours` into hourly buckets.
- **Cleanup** (daily) deletes expired raw events (batched at 5,000 per statement), expired hourly buckets and important events past `hourlyRetentionDays`, and stale patterns not seen since the hourly cutoff that also have no remaining bucket rows.

The rollup deletes minute rows with `DELETE ... RETURNING` and adds exactly those rows to the hour in the same statement, so a line that arrives late stays in the minute tier for the next pass. Reads use both tiers in one snapshot. All deletes are forward-only, following the healthcheck retention precedent.

## API and RLAC

The oRPC contract is `logstream-common/src/rpc-contract.ts`. The stream is the only team-scopable resource; events, patterns, and buckets are all scoped by their owning `streamId`. Ingest tokens are not a logstream resource - they are minted and rotated on the platform's push source.

The resource type and both access rules use the same noun, `stream`, so grants key on `logstream.stream` and the frontend gates check the same type (the keying rule in the [teams and resource-level access control guide](/checkstack/developer-guide/backend/teams/)). Each write procedure declares exactly one `instanceAccess` mode:

- `createStream` uses `create` (an owning team is written for the new id).
- `updateStream` and `deleteStream` use `by: "id"` on the stream id under the `manage` rule.
- `listStreams` and `listStreamSummaries` use `listFilter` (the handler applies the caller's read scope to the stream query, so pages and totals count only readable streams).
- The viewer reads (`searchEvents`, `getSeverityBuckets`, `getPatternBuckets`, `listPatterns`, `listImportantEvents`, `getStreamOverview`) use `by: "id"` under the `read` rule.
- The multi-stream reads behind **Explore > Logs, metrics and traces** (`searchEventsAcrossStreams`, `getSeverityBucketsAcrossStreams`, `listPatternsAcrossStreams`) take a stream scope instead of one id. They declare `{ by: "listFilter" }` and authorize in the handler: `authorizeStreamScope` from `@checkstack/telemetry-common` keeps the readable streams before any data is read, caps them at 20 and reports denied explicit ids. Each carries `accessNote: MULTI_STREAM_ACCESS_NOTE`; the behavior is pinned in `router.rlac.test.ts`. Search is one keyset query over `log_events_stream_ts_idx`. `countLogsAcrossStreams` backs the tab count (`countLinesForStreams`: one grouped query per tier over the severity buckets, no per-stream loop). A log stream has a nullable `environmentId` (`log_streams.environment_id`, a bare catalog environment id with no foreign key, set on `createStream` and `updateStream`, where `null` clears it). The environment must exist in the catalog: `createStream` and `updateStream` reject an unknown id with a BAD_REQUEST (`createEnvironmentValidator` from `@checkstack/telemetry-backend-api`, backed by the catalog `getEnvironment` read). The catalog emits the `core.resource.deleted` hook (`coreHooks.resourceDeleted`, resource type `catalog.environment`) when an environment is deleted, from the admin API and from GitOps; the plugin subscribes in work-queue mode and sets `environment_id` to null on affected streams (`clearDeletedEnvironment`, idempotent). `resolveStreamScope` returns it so every multi-stream read honors the scope's `environmentId`. See [Signals explorer tabs](/checkstack/developer-guide/frontend/signals-explorer/).
- The pattern writes (`createPattern`, `deletePattern`, `setPatternHidden`, `setPatternMuted`) use `by: "id"` on the owning `streamId` under the `manage` rule.
- `listPatternAlerts` uses `by: "id"` on the stream id under the `read` rule and a handler-enforced, caller-scoped healthcheck read (`accessNote`; pinned in `pattern-alerts.test.ts`).
- `listStreamsForPicker` uses `by: "type"`, so a team-scoped stream manager can populate the health-strategy stream dropdown without holding the global rule.

The backend gives `env.registerResource` a resolver for `logstream.stream` so the Teams UI can render grant names. Push-source tokens are a separate ingest-only authorization (platform-minted) and are never RBAC principals.

## Lifecycle events

Every committed write to a log stream announces the generic `core.resource.created`, `core.resource.updated` or `core.resource.deleted` hook with `resourceType: logstreamResourceTypes.stream` and the affected ids (ids only; a listener re-reads the record through the API). The service calls `emitResourceLifecycle` from `@checkstack/backend-api` with the transaction of the write (`tx`), so the event commits or rolls back with it.

```ts
await emitResourceLifecycle({
  tx,
  emitHook,
  event: "updated",
  resourceType: logstreamResourceTypes.stream,
  ids: [stream.id],
  changedFields: ["name"],
});
```

- `createStream` emits `created`; `updateStream` emits `updated` with the supplied body fields as `changedFields`; `deleteStream` emits `deleted` only when a stream was actually removed.
- Pattern writes (`createPattern`, `deletePattern`, `setPatternHidden`, `setPatternMuted`) and `setSystemLinks` change a sub-entity of the stream, so they emit `updated` with `changedFields` `["patterns"]` or `["systemLinks"]` (`setSystemLinks` only when the linked set changed).
- A deleted catalog environment clears `environmentId` on the streams that pointed at it and announces them as `updated` (`changedFields: ["environmentId"]`). A deleted catalog system drops its stream links and announces the affected streams as `updated` (`changedFields: ["systemLinks"]`).

## Token cache convention

The ingest auth path builds a plugin-scoped cache with `createIngestTokenCache` and keys token verdicts with `ingestTokenCacheKey(tokenHash)` (`ingest-token:<sha256hex>`). Using the API-owned builder guarantees the platform's push-token invalidation converges the exact scope and key this path caches under: the pod subscribes to the `telemetry.push-token.invalidated` hook (broadcast mode, filtered to `logstream.push`) and, on each event, deletes the affected positive key + miss marker (`revoked`) or clears the negative entry (`minted`). This is event-driven and cross-pod (the cache is the shared platform cache), so a rotated or revoked token stops authenticating on the next HTTP request. The 60 second TTL is only a backstop for a lost event, not the revocation mechanism. Do not hand-roll a different key or a raw provider key that would miss the scope prefix.

One narrow window remains TTL-bounded because it lives in pod-local memory that a shared-cache invalidation cannot reach: the per-pod negative cache for unknown token hashes expires within 30 seconds (only relevant to a token minted moments after its hash was probed, which the `minted` event also clears from the shared miss marker). The syslog path holds no token verdicts at all - the core syslog listener authorizes by stream binding, not a per-message token.
