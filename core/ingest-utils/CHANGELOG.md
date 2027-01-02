# @checkstack/ingest-utils

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/cache-api@1.0.1
  - @checkstack/cache-utils@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: @checkstack/ingest-utils exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - Moved to `@checkstack/ingest-utils/host`, which is for the platform only: `chunkTelemetryBatchItems`, `estimateTelemetryItemBytes`.
  - No longer exported, because no plugin used them: `TELEMETRY_ITEM_OVERHEAD_BYTES`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: Checkstack 1.0.0.

  The platform release (`@checkstack/release`, the Docker tag, About page and
  stamped SDK version) goes from 0.149 to 1.0.0. Every public package takes a
  major bump for the 1.0 release: packages on 0.x
  become 1.0.0, and the few packages already past 1.0 move to their next major.
  From here on the RPC contracts, `*-common` exports, extension points, slots,
  routes, GitOps kinds and the SDK follow semantic versioning and the API
  stability policy (per-plugin contract versions at `/api/<plugin>/v<N>/...` and
  `/rest/<plugin>/v<N>/...`, deprecation before removal, committed API
  snapshots).

  The breaking changes of this release are listed in the individual changesets
  and consolidated in the "Upgrading to 1.0" guide
  (`/checkstack/user-guide/installation/upgrading-to-1-0/`).

  This release fixes three bugs that every 0.x version has. The upgrade repairs
  what they left behind by itself:

  - With the BullMQ queue, failed background work was tried once and then dropped,
    and an event several parts of Checkstack waited for reached only one of them.
  - A secret inside a group of settings could be stored unencrypted and returned
    when the settings were read (the custom CA certificate of an LDAP sign-in, an
    early Vault credential, the backup of integration connections).
  - A plugin that changed its id started with empty tables next to its old data.

  BREAKING CHANGES:

  - Removed packages (no 1.0 release; stop depending on them): `@checkstack/infrastructure-common` and `@checkstack/infrastructure-frontend` are removed. The Queue and cache settings page lives in `@checkstack/queue-frontend` / `@checkstack/cache-frontend` (`/settings/queue-and-cache`); old `/infrastructure/config` URLs redirect.

- fe5dedc: 1.0 API sweep of the telemetry platform and the log, metric and trace stream plugins.

  Hardening (no procedure was renamed or removed):

  - Every request id (`id`, `streamId`, `patternId`, `sourceId`, `systemId`, `systemIds`, `satelliteId`, binding `streamId`, `teamId`, trace ids) is now a bounded string: 1 to 255 characters (`ResourceIdSchema` from `@checkstack/telemetry-common`; trace ids up to 128). Stream plugins export `LogStreamIdSchema`, `LogPatternIdSchema`, `MetricStreamIdSchema`, `TraceStreamIdSchema`, `TraceIdSchema`, `ServiceNameSchema` and `SpanNameSchema`.
  - `intervalSeconds` on telemetry sources is limited to 1..86400; the log search `text` to 1024 characters; `severityBands` / `bands` filters to the six bands; trace `serviceName` / `spanName` filters to 256 / 1024 characters; the Kubernetes events `namespace` to 253, selectors to 2048 and `apiServerUrl` to 2048 characters.
  - Docs index regenerated (telemetry sources input-limits section, OTLP wire codec import note).
  - Every field an API or AI caller sets on telemetry source create/update/test and on the stream id inputs now carries a description. The stream contracts' `environmentId` descriptions and AI tool text state that the id must be an environment that exists in the catalog (find it with `catalog.listEnvironments`) and that omitted or null (on update) means all environments; the multi-stream scope filter says the same.

  BREAKING CHANGES:

  - `@checkstack/ingest-utils`: removed the `export * from "@checkstack/otlp-wire"` re-export (import the OTLP wire codec, e.g. `encodeExportServiceResponse`, from `@checkstack/otlp-wire`).
  - `@checkstack/telemetry-backend`: `TelemetrySinkContribution.streamResourceType` is now required (was optional "during rollout"); a sink must declare the qualified ReBAC type of its streams.
  - `@checkstack/telemetry-common`: removed unused exports `WIRE_RECORD_SCHEMAS` and `WireRecordMap`.
  - `@checkstack/metricstream-common`: removed unused exports `MAX_SCRAPE_INTERVAL_SECONDS` and `METRICSTREAM_TOKEN_DISPLAY_PREFIX_LENGTH`.
  - RPC inputs of `telemetry`, `logstream`, `metricstream` and `tracestream` now reject ids longer than 255 characters and the other new bounds listed above (a request that used to pass with an oversized value now fails validation with BAD_REQUEST).

### Minor Changes

- fe5dedc: A sender with a wrong token no longer blocks others behind the same address.

  Logs, metrics, traces and webhook deliveries with a valid token or secret are accepted whatever else comes from their address. Only requests that fail the check count against the address, and only those get `429` once there are too many. The address follows `CHECKSTACK_TRUSTED_PROXY_HOPS`, like the sign-in limits. Many wrong tokens at once use a few database connections at most, and a token the server has accepted before is checked ahead of them. When very many unknown tokens wait, further ones get `429` and the sender tries again. A satellite that forwards for several streams sends its batch again as a whole then, and nothing of it is stored twice.

  `@checkstack/ingest-utils` exports `refuseUnauthenticated` and `TooManyLookupsError`, which `verify` throws when a token cannot be checked now.

- fe5dedc: One bad metric value no longer costs other data.

  - A value that is not a finite number is rejected, and a metric that already stored one shows its charts again without the affected minutes.
  - OTLP points marked as "no recorded value" are left out. They were read as 0, which looked like a counter restart.
  - Text the database cannot store is cleaned up on arrival. Should a write still fail, only the refused datapoints are dropped. A failure that passes is retried, and what is lost is counted on the stream.
  - Instances that write the same series at the same time no longer block each other, and an error in the ingest loop no longer stops the process.

  `@checkstack/ingest-utils` exports `storableText`, `storableKey`, `storableRecord` and `writeBatch`. `createFlushLoop` takes `onError`, and `flushNow` no longer rejects.

- fe5dedc: One copy of every shared module: `VisibilityBadge` moves to `@checkstack/ui`, the ingest response builders (`jsonResponse`, `badRequest`, ...) to `@checkstack/ingest-utils`, the stream environment check to `catalogEnvironmentExists` in `@checkstack/catalog-common`, and the late-bound hook pattern to `createLateBoundHook` in `@checkstack/backend-api`.
- fe5dedc: Data that arrives while a flush is running is no longer lost on shutdown, and a
  source that is enabled again accepts data at once. `createFlushLoop` now takes
  `hasPending` and offers `drain()`.

### Patch Changes

- fe5dedc: One bad log line no longer costs other lines.

  - Text the database cannot store (such as a NUL character) is cleaned up on arrival. Should a write still fail because of one value, only the refused line is dropped and counted on the stream. The error and pattern counts of the other lines are kept.
  - Numeric levels of the pino and bunyan loggers are understood: 30 is info, 40 warn, 50 error and 60 fatal. They were stored as fatal. Any other number outside the OpenTelemetry range counts as "no severity". Levels 10 and 20 are OpenTelemetry numbers too and are still read as info and error; send level names or map them in the stream's value mapping if your logger writes debug lines.
  - A batch from a satellite is read line by line. A line that cannot be read is counted as dropped in transit, and the rest of the batch is stored.
  - A full satellite buffer no longer loses track of a quiet stream's newest line.
  - A syslog connection that sends an endless length prefix is reset instead of being buffered.
  - Lines with a very large number of attributes are capped quickly.

  `@checkstack/logstream-common` exports `readSatelliteLogLine` and `ReceivedSatelliteLogBatchSchema`.

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: A cache invalidation also stops running loads of a plugin that brings its own copy of the cache helpers. The queue plugin template reads cron patterns in UTC and takes a time zone, like the queue contract asks. Two internal constants are no longer exported.
- fe5dedc: An installed plugin runs on the platform's own copy of the `@checkstack/*` packages, `zod`, `drizzle-orm` and `@orpc/*`.

  Security: before, an installed plugin could bring its own copy, and the platform then did not know which of its settings are secret. Such values were stored in plain text and returned to the browser. Values that were stored that way are encrypted automatically once the platform and the plugin have started. A package that would load another copy is refused.

  State that has to be one per process (registries, React contexts, brands) is now shared between copies in the backend and in the browser, and every error about a plugin carries a stable code such as `[CSP410]`, explained on the "Boot rules and errors" page.

  BREAKING CHANGES:

  - Ids are checked where they are written. `definePluginMetadata`, `defineHook`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `createApiRef`, `defineFieldKind`, `defineOptionsResolver` and `defineConfigRegistry` throw on an id that is not `<pluginId>.<name>`.
  - `defineFieldKind` throws when the id exists with another value schema.
  - The result viewer kinds are renamed: `tlsCertificateChain`, `dnsRecords` and `sqlResultGrid` to `healthcheck.<same name>`, `browserSteps` to `healthcheck-browser.steps`, `httpSteps` to `healthcheck-http.steps`.
  - A hook payload schema that transforms to another type no longer compiles, and emitting a payload the schema rejects is an error in development.
  - `DEFINED_ACTION`, `DEFINED_TRIGGER`, `DEFINED_OUTCOME` and `DEFINED_ENTITY_TRIGGER` are strings, so the compiler says `use defineAction()` for a plain object.
  - Display-name namespaces of an installed plugin start with its plugin id.

- fe5dedc: Migrate every call site to the one-object queue and cache signatures (`queue.enqueue({ data, options })`, `consume({ consumer, options })`, `scheduleRecurring({ data, options })`, `cancelRecurring({ jobId })`, `cache.get({ key })` / `set({ key, value, ttlMs })`, `CachedScope.wrap({ key, loader })`, `invalidate({ key })`, `invalidatePrefix({ prefix })`, `onError({ op, error })`) and the matching test fakes. No behaviour change.
- fe5dedc: Drop `@checkstack/*` dependencies the package never imports (evidence renderers now use `FactList` from `@checkstack/ui` instead of `@checkstack/problems-frontend`). A repo-wide guard keeps unused workspace dependencies from coming back.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/common@1.0.0
  - @checkstack/cache-utils@1.0.0
  - @checkstack/cache-api@1.0.0

## 0.2.3

### Patch Changes

- @checkstack/cache-api@0.3.23
- @checkstack/cache-utils@0.3.4
- @checkstack/otlp-wire@0.1.1

## 0.2.2

### Patch Changes

- @checkstack/cache-api@0.3.22
- @checkstack/cache-utils@0.3.3
- @checkstack/otlp-wire@0.1.1

## 0.2.1

### Patch Changes

- @checkstack/cache-api@0.3.21
- @checkstack/cache-utils@0.3.2
- @checkstack/otlp-wire@0.1.1

## 0.2.0

### Minor Changes

- 6c8b36b: Satellite forwarding hardening:

  - tracestream now persists per-stream satellite in-transit drop counts at
    parity with logstream/metricstream: a `dropped_in_transit_count` column
    on the activity table (additive migration) incremented durably by the
    capability handler (best-effort; an accounting failure can never change
    a batch's ack).
  - The satellite receivers' batch chunking and byte-budget estimation now
    live once in `@checkstack/ingest-utils` (`chunkTelemetryBatchItems`,
    `estimateTelemetryItemBytes`); the log/metric/trace receivers keep only
    their per-signal item shapes and caps. Behavior is pinned unchanged by
    the receivers' existing tests.

### Patch Changes

- Updated dependencies [6c8b36b]
  - @checkstack/otlp-wire@0.1.1
  - @checkstack/cache-api@0.3.20
  - @checkstack/cache-utils@0.3.1

## 0.1.0

### Minor Changes

- 4568dcc: Extract the source-agnostic ingest primitives into a new foundation-layer
  package `@checkstack/ingest-utils`, and refactor log-stream ingest to consume
  them. This is an internal refactor: log-stream behavior is unchanged (token
  format `ckls_`, cache-key strings, HTTP status semantics, buffer/flush timing,
  worker offload, ids, and migrations are all byte-identical), and
  `@checkstack/logstream-common`'s public exports are untouched.

  `@checkstack/ingest-utils` (BACKEND-ONLY - it imports `node:crypto` /
  `node:zlib`, so it must never be imported by a browser bundle) provides:

  - `createSourceTokenKit({ prefix })` - the node:crypto side of a source-token
    scheme (generate/hash + the format helpers), parameterized by prefix so each
    ingest plugin mints its own tokens. The browser-safe FORMAT half stays in each
    plugin's `*-common`.
  - `createIngestAuthenticator` + `NegativeTokenCache` + the coordinated
    `ingest-token:` / `ingest-token-miss:` cache-key builders and the
    plugin-scoped `createIngestTokenCache`.
  - `RateLimiter` (per-key soft limit) and `PreAuthRateLimiter` (per-IP pre-auth
    abuse limiter).
  - `readCappedBody` (size-capped body reader with async gunzip + inflated cap).
  - A generic bounded line+byte `IngestBuffer<T>` with per-key fair share.
  - `createFlushLoop` (the timer + single-inflight flush skeleton).
  - The OTLP wire codec (`ProtoReader` / `ProtoWriter`) and the signal-agnostic
    OTLP structure readers (`AnyValue` / `KeyValue` / `Resource`, the recursion
    depth guard) plus `encodeExportServiceResponse`.

  `@checkstack/logstream-backend` now delegates to these: its `token-crypto`,
  `ingest/auth`, `api/token-cache`, `ingest/buffer`, `ingest/rate-limit`,
  `ingest/http/body`, and `ingest/protobuf/wire` become thin re-export/adapter
  shims that preserve their existing names and shapes; the OTLP logs decoder keeps
  only its logs-specific message decoding; and the ingest pipeline consumes
  `createFlushLoop` for its timer/inflight mechanism while keeping its
  drain/worker-specific orchestration. The full log-stream backend suite (unit +
  integration + the load guard) passes unchanged.

- 4568dcc: Relocate the pure log/metric parsing and normalization code into the correct
  layers so it can be shared beyond the backends (e.g. by a satellite telemetry
  agent). This is an internal refactor: log-stream and metric-stream behavior is
  unchanged (token formats, HTTP status semantics, buffer/flush timing, parser
  output, ids, and migrations are all byte-identical). The full backend suites -
  unit, integration, and both load guards - pass unchanged, and the `*-common`
  browser-safety guards still pass.

  `@checkstack/otlp-wire` (new foundation leaf, ZERO node builtins so it is safe
  to import from browser-shipped `*-common` packages - enforced by a guard test)
  now owns the dependency-free protobuf wire codec (`ProtoReader` / `ProtoWriter`
  / `WireType`, the depth guard) and the signal-agnostic OTLP structure readers
  (`AnyValue` / `KeyValue` / `Attribute` / `Resource`, `encodeExportServiceResponse`,
  `bytesToHex`), moved out of `@checkstack/ingest-utils`.

  `@checkstack/ingest-utils` (still BACKEND-ONLY) re-exports everything it
  previously exported from `@checkstack/otlp-wire`, so its consumers keep
  compiling unchanged; it now depends on `@checkstack/otlp-wire`.

  `@checkstack/metricstream-common` gains the pure ingest halves, moved from the
  backend and kept browser-safe: the Prometheus text parser, the per-scrape
  max-series shaping (`capScrapeSeries`), OTLP metrics decode (over the
  `@checkstack/otlp-wire` readers), native metrics JSON parse, the OTLP-metrics
  datapoint normalization, and the datapoint timestamp-clamp helper.

  `@checkstack/logstream-common` gains the equivalent pure halves: OTLP logs
  decode/encode, the OTLP-logs and native NDJSON/JSON normalization, the RFC 5424
  syslog parser and the RFC 6587 framer, and the shared severity/attribute/clamp
  normalization helpers.

  `@checkstack/metricstream-backend` and `@checkstack/logstream-backend` now
  import those parsers/normalizers from their `*-common` package instead of
  owning them; the backends keep the endpoints, auth, gzip/body handling,
  buffers/flush, SSRF-guarded scrape fetch executor, and syslog listeners.

- 4568dcc: Add the satellite telemetry protocol + capability foundation (log/metric
  forwarding and satellite-side scraping build on this). All additions are
  additive and version-skew safe - every new field is optional and old peers
  ignore unknown message types and fields, so mixed-version fleets keep working.
  The existing health-result path is untouched.

  - `@checkstack/satellite-common`: new generic telemetry envelopes on the WS
    protocol - `telemetry_batch` / `capability_status` (satellite -> core) and
    `telemetry_ack` / `capability_config` (core -> satellite). `authenticate` and
    `heartbeat` gain an optional `capabilities` list. New flow-control constants
    (max in-flight, batch item/byte caps, per-connection dedupe window and
    bytes/min budget, ack timeout, pump interval).
  - `@checkstack/satellite-backend`: a `satellite.capability` extension point so
    domain plugins contribute a handler per `kind` (ingest a batch, build the
    pushed config, handle a status update) without satellite-backend depending on
    any domain plugin. The WS handler routes telemetry by kind, dedupes resent
    batchIds per connection, enforces a per-connection byte budget (over-budget =
    retryable ack, never a disconnect), acks every batch, and pushes
    `capability_config` on connect and on `notifyCapabilityConfigChanged`
    (cross-pod via a broadcast domain event). Advertised capabilities are
    persisted on a new `satellites.capabilities` column and surfaced on the read
    model.
  - `@checkstack/satellite` (agent): a `TelemetryClient` that buffers per-kind
    (bounded, drop-oldest, counted) and forwards over a credit window (at most N
    unacked batches, chunked to the item/byte caps, monotonic per-connection
    batchId, resend-until-ack, drop-and-count on a terminal ack). Capabilities are
    advertised from env flags; an agent capability registry routes pushed
    `capability_config` to a consumer and sources `capability_status` back.
  - `@checkstack/ingest-utils`: `IngestBuffer` gains an opt-in `dropOldest` mode
    (evict oldest to admit new items, report how many were dropped) and a
    `drainChunk` for bounded FIFO draining. The default reject-new behavior the
    backend ingest endpoints rely on is unchanged.

  BREAKING CHANGE: none. The platform is in beta; this is purely additive.

### Patch Changes

- 4568dcc: Harden parsing and dispatch flagged by CodeQL (5 high-severity alerts):

  - Ingest-token extraction (`ckls_`/`ckms_`/generic source tokens) matched the
    `Authorization` header with `^Bearer\s+(.+)$`, whose `\s+` and `.+` overlap on
    whitespace and backtrack polynomially on crafted input (ReDoS). It now matches
    only the `Bearer ` scheme prefix and slices the remainder - linear time, same
    behavior.
  - The Prometheus text parser's `# TYPE`/`# HELP` line regex had the same
    overlapping-quantifier shape (`\s*(.*)$`); it now matches through the metric
    name and slices the rest.
  - The satellite client resolved a pending capability-secret callback from a map
    keyed by the untrusted `requestId` and invoked it directly, which reads as an
    unvalidated dynamic dispatch. The pending entry is now an object with a
    statically-named `settle` method, so the invocation is never a callee derived
    purely from external input.

- 4568dcc: Attribute satellite in-transit telemetry drops PER STREAM instead of a single
  connection-level count. Previously a satellite reported one aggregate
  `droppedSinceLast` per batch, and each core handler charged that full count to
  every stream the batch touched - so a multi-stream batch over-counted the loss
  on every stream, and a drop that belonged to one stream was smeared across the
  others.

  - Wire: `telemetry_batch.droppedSinceLast` (a single number) is replaced by
    `droppedByGroup` - a map of per-group drop counts, keyed by an opaque domain
    group string the capability handler interprets (the stream token for the
    forward paths, the scrape target id for `metric-scrape`). The whole satellite
    telemetry feature is unreleased, so this is a clean replacement, not a
    breaking change to any shipped agent.
  - Agent (`@checkstack/satellite`): the telemetry client buckets buffered items
    by a caller-supplied `groupKeyOf`, so drop-oldest eviction is naturally
    per-group; the loss rides the next batch's `droppedByGroup`. A terminal ack's
    `rejected` is no longer folded back into the agent's drop counter - that is a
    core-side outcome the core attributes itself, and folding it double-counted
    the loss and (for a bad token) misattributed it to unrelated streams.
  - `@checkstack/ingest-utils`: `IngestBuffer` (drop-oldest mode) now reports
    `droppedByKey` alongside the aggregate `dropped`, so a caller can attribute
    each eviction to the key it belonged to.
  - Core handlers (logstream forward, metricstream forward + scrape) resolve each
    `droppedByGroup` key to its stream - reusing the same token-verdict / target
    -binding lookups the payload uses - and record the loss against that stream
    alone. A key that no longer resolves to a stream (unknown/revoked token,
    unbound target) is left unattributed rather than charged elsewhere.

- Updated dependencies [4568dcc]
  - @checkstack/otlp-wire@0.1.0
  - @checkstack/cache-api@0.3.19
  - @checkstack/cache-utils@0.3.0
