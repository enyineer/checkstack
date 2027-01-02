# @checkstack/satellite

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/healthcheck-backend-api@1.0.1
  - @checkstack/healthcheck-common@2.0.1
  - @checkstack/healthcheck-execution@1.0.1
  - @checkstack/ingest-utils@1.0.1
  - @checkstack/logstream-common@1.0.1
  - @checkstack/metricstream-common@1.0.1
  - @checkstack/otlp-wire@1.0.0
  - @checkstack/satellite-common@1.0.1
  - @checkstack/script-packages-backend@1.0.1
  - @checkstack/script-packages-backend-api@1.0.1
  - @checkstack/telemetry-common@1.0.1
  - @checkstack/tracestream-common@1.0.1
  - @checkstack/k8s-events-common@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: Health-check and satellite extension contracts frozen for 1.0.

  BREAKING CHANGES:

  - The health-check contracts moved from `@checkstack/backend-api` to `@checkstack/healthcheck-backend-api` (no re-export): `HealthCheckStrategy`, `HealthCheckStrategyBase`, the collector contract and registry types, `VersionedAggregated` and the aggregation helpers, `baseStrategyConfigSchema`, both extension points. `backend-api` no longer depends on `healthcheck-common`; the dependency-direction guard now models a foundation layer (backend-api, frontend-api, common, ui) that may not depend on domain packages.
  - `coreServices.healthCheckRegistry`, `coreServices.collectorRegistry` and the matching `RpcContext` fields are gone. The health-check plugin owns the registries: use `healthcheckServices.healthCheckRegistry` / `healthcheckServices.collectorRegistry`. The registry service resolves qualified ids only. The plugin manager has no health-check uninstall special case; the owned-registry sweep removes contributions.
  - Object arguments: `createClient({ config, signal })`, `connect({ config, signal })`, `mergeResult({ existing, run })`, `mergeAverage|Rate|Counter|MinMax({ existing, ... })`, `merge*States({ a, b })`, `mergeAggregatedStates({ a, b })`, `getCollectorsForPlugin({ pluginId })`. `ConnectedClient.close()` is async (awaited within a 5 s window). `HealthCheckClientOptions` and `HealthCheckResult` are removed.
  - `CollectorResult.error` is `string | CollectorFailure`. `HealthCheckStrategy.category` is an open string with `categoryLabel`; the strategy DTO carries `category`, `categoryLabel`, `categoryOrder` (no closed enum). `setupInstructions` is `Text`. Strategy and collector DTOs carry registry metadata; collectors may declare `requiresCapabilities`. Extension-point `register()` returns `{ dispose() }`.
  - Satellite: plugins are discovered through `checkstack.satellite: true` in `package.json` (not by directory name); capability kinds are qualified (`logstream.forward`, `metricstream.forward`, `tracestream.forward`, `telemetry.pull`) and handlers declare `payloadVersion`; the wire carries optional protocol and payload versions; the check bridge is a single-owner extension point. The advertised satellite capability `telemetry-pull` (stored on the satellite row) is unchanged, so no data migration is needed.
  - `healthcheck.check.completed` / `.failed` hook `timestamp` is an ISO-8601 UTC string.

### Minor Changes

- fe5dedc: Give the integration and script-package contracts their own packages, so a plugin never depends on another plugin's runtime

  `@checkstack/integration-backend-api` holds what an integration provider or an action with a stored connection needs. `@checkstack/script-packages-backend-api` holds `scriptPackageRootRef`, the service that tells a script runner where the installed npm packages are, on a core instance and on a satellite. A plugin loaded by a satellite can now depend on that service; a dependency the satellite does not have fails the load with the service's name instead of handing `undefined` to `init`.

  BREAKING CHANGES:

  - `integrationProviderExtensionPoint`, `connectionStoreRef`, `ConnectionStore`, `IntegrationProvider`, `ConnectionOption`, `GetConnectionOptionsParams`, `ProviderDocumentation`, `TypedProviderConnection`, `parseConnectionConfig` and `ConnectionConfigInvalidError` moved from `@checkstack/integration-backend` to `@checkstack/integration-backend-api`.
  - `TestConnectionResult` is removed: use `ConnectionTestOutcome` from `@checkstack/common`.
  - `defineIntegrationProvider` and the `Erased*` / `Registered*` provider types are no longer exported. Pass the provider to `integrationProviderExtensionPoint.register(...)`.
  - `ResolutionRootStatus` is now `ScriptPackageRoot` in `@checkstack/script-packages-backend-api`. A plugin asks `scriptPackageRootRef` instead of calling `resolveResolutionRoot*`.
  - `EMPTY_MASKING_CONTEXT` and `SecretMaskingContext` are exported by `@checkstack/backend-api` only.
  - The unused `automationRegistriesRef` and `automationArtifactStoreRef` services are removed.

- fe5dedc: Assertion model v2. Rules can be grouped as All of, Any of or None of (one level). Each rule or group has a severity (Unhealthy or Degraded), rules can be optional, and every rule has a stable id. Rules on a list can explicitly match every, any, none or one indexed item, and the failing item is reported. Each rule declares an expected type. The engine fixes these semantic defects:

  - messages use field labels and units instead of internal names;
  - a missing field fails, or is skipped when the rule is optional;
  - `exists` and `isNull` are distinct;
  - numbers are never silently coerced;
  - an invalid or unsafe regex is rejected when the check is saved, and matching is bounded in size;
  - the actual value is shown with its type;
  - a rule error is a third state.

  The run verdict is the worst failing severity, or a transport failure with its stage. A degraded run counts toward the degraded threshold only. Each collector declares a result contract with `defineCollectorResult` (assertable fields, default rules, viewer). Stored rule lists migrate to the v2 shape, and failing runs plus the last healthy run keep a capture of the raw response.

  BREAKING CHANGES:

  - `@checkstack/backend-api` no longer exports `evaluateAssertion`, `evaluateAssertions`, `evaluateJsonPathAssertions` or the field factories `numericField`, `timeThresholdField`, `stringField`, `booleanField`, `enumField`, `jsonPathField`, `arrayField`, nor the operator enums `NumericOperators`, `StringOperators`, `BooleanOperators`, `ArrayOperators` and `DynamicOperators`. Use `evaluateAssertionSet`, `validateAssertionSet` and `operatorsForKind` from `@checkstack/common`.
  - `CollectorStrategy` requires `resultContract`. Declare it with `defineCollectorResult({ schema, assertable, defaults })` from the same schema as `result`.
  - `@checkstack/healthcheck-common` replaces `CollectorAssertionSchema` / `CollectorAssertion` with `CollectorAssertionsSchema` (an assertion set: rules and groups). `CollectorDto` has a required `result` contract DTO.
  - A rule on a missing field now fails unless it is `optional`, including negative rules (`notEquals`, `notContains`, `notIncludes`) that used to pass.
  - The AI capability schema returns `assertable` (fields with their operators) and `defaultRules` instead of `assertionOperators`.
  - Stored run outcomes JSON-quote string actual values (`"ok"`) so text and numbers stay distinguishable.

- fe5dedc: The satellite agent reports which health-check strategies its host can run (for example whether it has a browser) in `authenticate` and every `heartbeat`, independent of the capability flags: reporting it does not switch the telemetry client on. A strategy whose `readiness()` throws is reported not ready with the error as the reason.
- fe5dedc: Add one-off test runs on satellites. The protocol gains `test_run` (core to satellite: an assignment with resolved run secrets and a correlation id) and `test_result` (satellite to core: the raw result or an error). The satellite runs a test once and reports nothing as a run. `satellite-backend` routes a test to whichever pod holds the satellite's socket through the shared cache and a broadcast hook that carries ids only, accepts an answer only from the satellite it was sent to, and exposes it as `SatelliteCheckBridgeRegistry.runTest`.
- fe5dedc: Check types explain themselves without technical words: every setting says what it is for and shows an example, and a type is called the same in the picker, in its check items and in the docs. Each type says what a check without a check item does. "Multi-step HTTP request" is a type of its own on the first screen, and templates are listed in the group they belong to. A browser check and a multi-step request warn when their steps may take longer than the whole check.
- fe5dedc: A failed run says what failed, where and why in plain words, also when an older release stored it. A run that could not connect names the address and the cause ("Could not connect to orders-db:5432: connection refused"), and a multi-step request names the step and the field ("Check out: status code 500, expected 200") instead of `steps.check_out.statusCode`.

  New: a collector can put result fields that depend on its settings in words (`describeResult`), and a strategy can say where it connects to (`describeTarget`, answered by `HealthCheckStrategyBase` for the usual field names). `getDetailedHistory` takes `latestFailureOf`: the newest run that did not pass of each listed check, in one read.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: One error that no code handled no longer stops all checks and notifications of an instance or a satellite. It is logged with its stack trace and counted in the metric `checkstack_process_unhandled_errors_total`. After a rejected promise or a broken connection the process keeps running. After any other error it shuts down in order and exits with code `1`, so a supervisor starts it again. Errors during the start still end the process.
- fe5dedc: Scripts get exactly the package versions the server installed. When a package was needed in two versions, servers and satellites could use the wrong one for your scripts. They now install from the lockfile of the central server. An affected installation is resolved again once after the update, with the packages that are installed now. If you changed the allowed packages since then, click **Install now** instead; satellites get the correct versions after you update them.

  - Packages with builds for other systems (`chokidar`, `esbuild`), prerelease versions and packages from your own npm registry can be installed.
  - An installation that fails or is interrupted never leaves a half-filled package folder in use.
  - A server or satellite that could not get its packages tries again by itself and keeps the packages of the last good installation, also after a restart.
  - Packages with an old-style name (`JSONStream`) or a version with a build part no longer break the page.

- fe5dedc: Kubernetes event sources keep the newest events when there are more than the maximum per pull, and log a warning that some are missing. They used to stop at the maximum without a warning, which always left out the namespaces that come last in the alphabet.

  `@checkstack/k8s-events-common` exports `K8S_EVENTS_TRUNCATED_MESSAGE`.

- fe5dedc: A check that cannot run is always recorded as a failure of the right environment.

  - A run that fails before it collects anything (a broken configuration, a refused connection, a timeout) is stored for its environment, counts for the status, opens the problem and starts "health check failed" automations. It no longer closes an open problem.
  - A database problem while a finished check is saved never counts as a failure of its target. The result is saved again a moment later.
  - The timeout of a run now also covers reading its secrets, so a secret store that does not answer fails the run instead of blocking it.
  - A check whose collector plugin is not installed fails and names the collector. Before, it was reported healthy.
  - A check that runs only on satellites becomes degraded while none of them is online. Before, it kept its last status.
  - A result with characters the database cannot store is cleaned and saved. Before, the run was lost.

- fe5dedc: One bad log line no longer costs other lines.

  - Text the database cannot store (such as a NUL character) is cleaned up on arrival. Should a write still fail because of one value, only the refused line is dropped and counted on the stream. The error and pattern counts of the other lines are kept.
  - Numeric levels of the pino and bunyan loggers are understood: 30 is info, 40 warn, 50 error and 60 fatal. They were stored as fatal. Any other number outside the OpenTelemetry range counts as "no severity". Levels 10 and 20 are OpenTelemetry numbers too and are still read as info and error; send level names or map them in the stream's value mapping if your logger writes debug lines.
  - A batch from a satellite is read line by line. A line that cannot be read is counted as dropped in transit, and the rest of the batch is stored.
  - A full satellite buffer no longer loses track of a quiet stream's newest line.
  - A syslog connection that sends an endless length prefix is reset instead of being buffered.
  - Lines with a very large number of attributes are capped quickly.

  `@checkstack/logstream-common` exports `readSatelliteLogLine` and `ReceivedSatelliteLogBatchSchema`.

- fe5dedc: Telemetry sources recover and report their state reliably.

  - A scrape ends with its time limit even when the target stalls in the middle of its answer, and one slow source no longer takes all workers.
  - Quick changes to a syslog source no longer leave an old listener behind. A listener that could not start is tried again every minute, and its failure is cleared once it runs.
  - Sources whose type verifies deliveries with its own function accept their deliveries.
  - Deleting a satellite marks the telemetry sources that ran on it as failing, instead of letting them stop silently. Sources of satellites that were deleted before the update are marked at the next start.

- fe5dedc: Satellites run your checks more reliably:

  - An edited check runs with its new settings at once, and unchanged checks keep their rhythm. Before, an edit could go unnoticed until the satellite restarted.
  - A check that hangs is stopped after its timeout and reported as failed, and the same check never runs twice at once.
  - A dead connection is noticed within a minute, and the satellite connects again.
  - Results are kept until the server confirms them, so a connection that drops no longer loses them.
  - Checks that start together no longer all start in the same moment.
  - A check stored by an older version runs with its settings brought up to date.

- fe5dedc: Migrate to the 1.0 backend-api surface: import zod from `"zod"` (with `zod` as a runtime dependency), call the `env` and `rpc` registration methods with typed objects, take privileged services from `hostServices`, and use the new resource-resolver, extension-point and pinned-artifact shapes. No behaviour change.
- fe5dedc: Checkstack runs on Bun 1.5.0. The server and satellite images now name the exact Bun version they were tested on, instead of picking up whatever version is newest when the image is built.
- fe5dedc: A satellite checks each script package archive against the hash the core sends before unpacking it.
- fe5dedc: A satellite keeps running its checks while the core is unreachable and sends the results after it reconnects. Only checks that need a secret from the core wait for the connection.
- fe5dedc: Count nouns are now pluralised through `countLabel` instead of a hard-coded
  plural, so the UI never prints "1 runs", "Delete 1 systems", "1 spans" or
  "1 records".

  `@checkstack/common` exports `countLabel({ count, singular, plural? })`, which
  returns "1 run" / "3 runs" (the plural defaults to the singular plus "s";
  irregular nouns such as "series" pass `plural` explicitly). Every frontend,
  common and backend surface that interpolated a count before a plural noun now
  uses it, and the delete-confirm dialogs read "Delete this system?" instead of
  "these 1 systems". A new `scripts/count-plurals.test.ts` guard fails on any
  count interpolation followed by a plural noun in a frontend or common source.

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: A health-check problem no longer shows a record's id where its name belongs. Results from a satellite now carry the name of their environment. A name that cannot be read is taken from the open problem, or reads "Unknown environment" (system, check), and the next run that knows it corrects the problem. An upgrade step names the problems that release candidates stored with an id, closed ones too. Notifications already sent are not changed.
- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: Harden the use of installed script packages.

  The editor's type lookup accepts package names only, and no longer caches an empty answer while an instance is still installing. A running script keeps its package tree when a new install finishes. A satellite installs only the package list that matches the install it asked for.

- fe5dedc: The platform imports its own names from the `/host` entries of the shared packages, and the code examples in the API documentation compile against the current API.
- fe5dedc: The satellite agent loads its health-check strategies and collectors again. Strategy and collector plugins register through the `healthcheck.strategy` and `healthcheck.collector` extension points, which the satellite did not provide, so every plugin failed to load and the agent ran no checks.
- fe5dedc: Scripts with npm packages run on satellites started from the official images. The images had no data directory the satellite may write to, so every sync of the script packages failed with "permission denied" and such scripts could not load their packages. The images now set `CHECKSTACK_DATA_DIR=/app/data`, like the core image; mount a volume there to keep the packages when the container is replaced.
- fe5dedc: Satellites and the core can be updated in any order. A satellite on 0.x names its log, metric, trace and scrape channels differently, and an updated core dropped what it sent. The core now understands an old satellite and answers in its terms, and an updated satellite does the same with an old core.

  A capability handler declares the old name with `preVersioningKind`. A capability that is new in 1.0 needs none.

- fe5dedc: Scripts that import npm packages no longer fail right after a start. A new container has no packages on its disk yet, and an event that waited in the queue, or a check that was due, ran its script before they were there. Such a script now waits up to two minutes for the packages.
- fe5dedc: New procedure and assistant tool `metricstream.countMetricsAcrossStreams`: how many metrics reported in a time range, by name. `countSeriesAcrossStreams` stays and counts series.

  Events and problems about logs, metrics and traces are described in plain words: "recorded 320 failed steps in one minute, far more than its usual 12 a minute".

  The lines, values and steps per minute of a stream are now what arrived in about the last minute. Before, one delivery was multiplied by the number of flushes in a minute, so 60 lines received at once showed as 7,200 per minute. Three automatic migrations let the stored rate hold fractions.

  "Turn logs into a metric" (before: "Logs to metric") explains its fields in plain words, and the error shown for a source that does not work no longer starts with "Error:".

- fe5dedc: The command that starts a satellite is complete: the address of Checkstack, the client ID and the token are filled in and quoted, so you can paste it as it is. Change the address in the dialog when the other network uses another one. "Rotate token" is now "Replace token", and it shows the same full command, which also removes the old container.

  The list and the edit dialog name the satellite when it cannot run a check type, for example "EU West has no browser installed.", and say what to do. A token that could not be replaced, or a satellite that could not be saved, says why in the dialog.

- fe5dedc: Drop `@checkstack/*` dependencies the package never imports (evidence renderers now use `FactList` from `@checkstack/ui` instead of `@checkstack/problems-frontend`). A repo-wide guard keeps unused workspace dependencies from coming back.
- fe5dedc: Test now no longer says "Passed" for a script check that returned `success: false`, threw or did not compile. A check item that could not complete now fails the test with its own message, exactly like a real run.

  - New shared `gradeCheckItem` / `collectorErrorOf` / `COLLECTOR_ERROR_KEY` in `@checkstack/healthcheck-common`: the run executor, satellite ingest and the editor's live re-grade all grade a check item through it.
  - `ResultEnvelope` gains an optional `itemErrors` list (items that could not complete, with their why); the health-check run envelope fills it.
  - The test panel says "Check completed" instead of "Request completed" for every check type, and the rule verdict chip no longer puts a space before its comma ("Passes, got 200").
  - The inline script starter no longer greets an empty system name in a test without a system.

- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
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
- Updated dependencies [bbd7a96]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/satellite-common@1.0.0
  - @checkstack/healthcheck-common@2.0.0
  - @checkstack/logstream-common@1.0.0
  - @checkstack/metricstream-common@1.0.0
  - @checkstack/telemetry-common@1.0.0
  - @checkstack/tracestream-common@1.0.0
  - @checkstack/script-packages-backend@1.0.0
  - @checkstack/script-packages-backend-api@1.0.0
  - @checkstack/healthcheck-backend-api@1.0.0
  - @checkstack/healthcheck-execution@1.0.0
  - @checkstack/k8s-events-common@1.0.0
  - @checkstack/ingest-utils@1.0.0
  - @checkstack/otlp-wire@1.0.0

## 0.9.10

### Patch Changes

- Updated dependencies [8b8bc53]
- Updated dependencies [8b8bc53]
- Updated dependencies [8b8bc53]
  - @checkstack/logstream-common@0.6.1
  - @checkstack/metricstream-common@0.6.0
  - @checkstack/backend-api@0.38.0
  - @checkstack/script-packages-backend@0.4.15
  - @checkstack/healthcheck-execution@0.35.9
  - @checkstack/healthcheck-common@1.22.1
  - @checkstack/tracestream-common@0.3.1
  - @checkstack/satellite-common@0.13.2

## 0.9.9

### Patch Changes

- Updated dependencies [d82df87]
  - @checkstack/metricstream-common@0.5.0

## 0.9.8

### Patch Changes

- Updated dependencies [4df3788]
- Updated dependencies [422a2c4]
  - @checkstack/healthcheck-common@1.22.0
  - @checkstack/metricstream-common@0.4.0
  - @checkstack/logstream-common@0.6.0
  - @checkstack/tracestream-common@0.3.0
  - @checkstack/backend-api@0.37.1
  - @checkstack/satellite-common@0.13.1
  - @checkstack/script-packages-backend@0.4.14
  - @checkstack/telemetry-common@0.3.1
  - @checkstack/healthcheck-execution@0.35.8
  - @checkstack/k8s-events-common@0.1.6

## 0.9.7

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [712a51d]
- Updated dependencies [114acf5]
- Updated dependencies [4a4dce4]
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/healthcheck-common@1.21.0
  - @checkstack/logstream-common@0.5.0
  - @checkstack/metricstream-common@0.3.0
  - @checkstack/tracestream-common@0.2.0
  - @checkstack/satellite-common@0.13.0
  - @checkstack/telemetry-common@0.3.0
  - @checkstack/secrets-common@0.5.0
  - @checkstack/script-packages-backend@0.4.13
  - @checkstack/healthcheck-execution@0.35.7
  - @checkstack/k8s-events-common@0.1.5
  - @checkstack/ingest-utils@0.2.3
  - @checkstack/otlp-wire@0.1.1

## 0.9.6

### Patch Changes

- b946952: Close the DNS-rebinding window in `createGuardedFetch`. No configuration changes are needed.

  - `backend-api`: `createGuardedFetch` now sends each request through a pinned `node:http`/`node:https` transport by default. The host is resolved once, every returned address is validated against the deny list (including IPv6 spellings of a denied IPv4 address), and the connection is made to exactly that validated address, so a short-TTL name can no longer pass the check and then connect to `169.254.169.254` or loopback. The hostname is kept for the `Host` header, TLS SNI and certificate verification, and the returned `Response` behaves like `fetch` (all headers incl. multiple `set-cookie`, streaming body, gzip/deflate/br/zstd decoding, abort via `signal`, redirects re-validated per hop). When an `HTTP_PROXY`/`HTTPS_PROXY` environment proxy applies to the target (and `NO_PROXY` does not exempt it), the request keeps going through `fetch` so proxied deployments keep working. New helper `resolveAndValidateAddresses` returns every validated address for a host.
  - `satellite`: the Prometheus pull executor uses the pinned transport in production (previously it always passed the global `fetch`).
  - `integration-webhook-backend`: the "Send Webhook" automation action uses the pinned transport in production (previously it always passed the global `fetch`).

  HTTP health checks intentionally stay on native `fetch` (HTTP/2 and timing), so a narrow DNS-rebind window remains for health checks only.

- b946952: Harden outbound-request SSRF guards. No configuration changes are needed; legitimate targets (including internal RFC1918 hosts) keep working.

  - `backend-api`: the shared egress guard (`ipInCidr` / `findBlockingCidr`, used by `resolveAndValidateHost`, `createGuardedFetch` and notification egress) now recognizes IPv6 addresses that embed an IPv4 address (IPv4-mapped `::ffff:a9fe:a9fe`, IPv4-compatible, NAT64 `64:ff9b::/96` and `64:ff9b:1::/48`, 6to4, Teredo) and also checks the embedded IPv4 against the IPv4 deny ranges, so a blocked IPv4 target can no longer be reached through its IPv6 spelling. `createGuardedFetch` now rewrites the method on redirect exactly like native `fetch` (only POST becomes GET on 301/302; HEAD stays HEAD on 303).
  - `ai-backend`: `ai.probeUrl` now matches private ranges through the shared guard (fixing the hex-normalized `[::ffff:169.254.169.254]` bypass) and issues the request through `createGuardedFetch` (redirects still not followed).
  - `healthcheck-http-backend`: redirects are still followed (up to 20 hops), but now manually, re-validating every hop against the same egress denylist; `Authorization`/`Cookie` are dropped on a cross-origin hop. Behind a configured proxy, behavior is unchanged.
  - `satellite`: the Prometheus pull executor follows redirects through `createGuardedFetch`, re-validating every hop and dropping the bearer token on a cross-origin hop.
  - `integration-webhook-backend`: the "Send Webhook" automation action now applies the same default egress policy as the HTTP health check (cloud-metadata, link-local, IPv6 ULA blocked; RFC1918 and loopback still allowed) and re-validates every redirect hop.
  - `healthcheck-ping-backend`: a host starting with `-` is rejected (after templating) instead of being passed to `ping`, where it would be parsed as an option.

- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/healthcheck-common@1.20.0
  - @checkstack/common@0.24.1
  - @checkstack/healthcheck-execution@0.35.6
  - @checkstack/satellite-common@0.12.3
  - @checkstack/secrets-common@0.4.0
  - @checkstack/script-packages-backend@0.4.12
  - @checkstack/ingest-utils@0.2.2
  - @checkstack/logstream-common@0.4.4
  - @checkstack/metricstream-common@0.2.4
  - @checkstack/otlp-wire@0.1.1
  - @checkstack/telemetry-common@0.2.2
  - @checkstack/tracestream-common@0.1.4
  - @checkstack/k8s-events-common@0.1.4

## 0.9.5

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/healthcheck-execution@0.35.5
  - @checkstack/script-packages-backend@0.4.11

## 0.9.4

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3
  - @checkstack/script-packages-backend@0.4.10
  - @checkstack/healthcheck-execution@0.35.4

## 0.9.3

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2
  - @checkstack/healthcheck-execution@0.35.3
  - @checkstack/script-packages-backend@0.4.9
  - @checkstack/healthcheck-common@1.19.3
  - @checkstack/satellite-common@0.12.2

## 0.9.2

### Patch Changes

- @checkstack/healthcheck-common@1.19.2
- @checkstack/logstream-common@0.4.3
- @checkstack/telemetry-common@0.2.1
- @checkstack/tracestream-common@0.1.3
- @checkstack/backend-api@0.35.1
- @checkstack/satellite-common@0.12.1
- @checkstack/k8s-events-common@0.1.3
- @checkstack/metricstream-common@0.2.3
- @checkstack/script-packages-backend@0.4.8
- @checkstack/healthcheck-execution@0.35.2

## 0.9.1

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/healthcheck-common@1.19.1
  - @checkstack/metricstream-common@0.2.2
  - @checkstack/tracestream-common@0.1.2
  - @checkstack/logstream-common@0.4.2
  - @checkstack/backend-api@0.35.0
  - @checkstack/satellite-common@0.12.0
  - @checkstack/telemetry-common@0.2.0
  - @checkstack/healthcheck-execution@0.35.1
  - @checkstack/k8s-events-common@0.1.2
  - @checkstack/script-packages-backend@0.4.7
  - @checkstack/secrets-common@0.3.4
  - @checkstack/ingest-utils@0.2.1
  - @checkstack/otlp-wire@0.1.1

## 0.9.0

### Minor Changes

- be74b01: Satellites run per environment, and can be scoped to specific ones

  Satellites were handed no environment information at all, so every result they
  reported was stored env-less. On a system with environments that meant satellite
  checks contributed nothing to per-environment health - and, until the preceding
  fix, were labelled "Old checks" for it.

  A satellite now fans out exactly as the local executor does:

  - `getAssignmentsForSatellite` resolves each assignment's effective environments
    and sends them with the assignment.
  - The agent schedules ONE run per environment and reports each result with its
    `environmentId`, so per-environment history, charts and rollups include
    satellite results.
  - Collectors on a satellite now receive the `environment` run-context block, so
    `{{ environment.<key> }}` templating resolves there exactly as it does locally.

  **A satellite can also be scoped to specific environments.** Without that, every
  satellite would probe every environment - a staging-network satellite would start
  failing prod checks it has no route to, and one per-environment slice would merge
  results from satellites in different networks. A new `satelliteEnvironmentIds`
  map on the assignment scopes each satellite: an absent key means "all
  environments" (so every existing assignment behaves exactly as before), `[]` means
  one env-less run, and a list narrows to those ids. A satellite can only ever
  narrow the assignment's own selector, never widen it.

  Both protocol additions are optional, for version skew in either direction: an
  older satellite sends no `environmentId` and its runs are stored env-less as they
  always were, while an older core sends no environments and the agent falls back to
  a single env-less run.

  The assignment's Execution panel gains a per-satellite environment picker,
  shown for each assigned satellite once the system has environments.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

- be74b01: Expand system/environment custom fields in satellite health checks, via one shared execution engine

  Thanks to @stuajnht for reporting: a system or environment custom field
  referenced with `{{ system.metadata.<key> }}` / `{{ environment.<key> }}` in a
  health check was NOT expanded when the check ran on a satellite - the raw
  template reached the probe. The core queue executor grew a per-run templating
  pass, but the satellite's execution loop was a hand-maintained COPY that never
  did, so the two drifted.

  The fix removes the copy. A new lean package `@checkstack/healthcheck-execution`
  owns the shared execution engine - render the strategy + collector
  `x-templatable` fields against the run's environment/system context, build the
  transport client, run the collectors, close the client - and BOTH the core
  queue executor and the satellite now run through it. Templating, the
  secret-then-template ordering, and the per-collector fan-out therefore cannot
  drift between core and satellite again. Each side keeps only its genuine edges
  as injected hooks: the core resolves secrets from its database and does
  migrate-on-read; the satellite resolves them just-in-time over its socket.

  Also fixed: transport sub-phase timings (DNS / connect / TLS / wait / transfer)
  are now measured AT THE PROBE and reported by satellites, so a satellite run's
  `metadata.timings` matches a local run's. The core cannot derive the timing of a
  probe it did not run - and may have no route to a target a satellite can reach -
  so the satellite must produce these; the core persists them as-is.

### Patch Changes

- be74b01: Fix satellite crash-loop on startup (ENOENT reading `@checkstack/k8s-events-common`)

  Thanks to @stuajnht for reporting: satellite releases 134 and 135 crash-loop at
  startup with `error: ENOENT reading ".../@checkstack/k8s-events-common"`, while
  133 works. The k8s-events telemetry pull executor (added in 134) imports
  `@checkstack/k8s-events-common` eagerly at module load, but the satellite Docker
  image pruned it away, so the agent crashed before any check could run.

  Two root causes, both fixed:

  - `k8s-events-common` lived under `plugins/`, unlike its sibling telemetry
    contracts (`metricstream-common`, `logstream-common`, `tracestream-common`),
    which are in `core/`. A `core/` package (the satellite) importing a
    `plugins/` package is a dependency-direction violation; the package now lives
    in `core/` alongside its siblings.
  - The satellite image prune deleted every plugin except the `healthcheck-*` /
    `collector-*` backends by name pattern, which silently dropped any other
    package the satellite needs. The prune is now driven by the dependency graph:
    it keeps the transitive runtime-dependency closure of the satellite plus every
    plugin it loads dynamically at runtime (using those backends as extra roots,
    so they are never pruned by accident). The "which plugins does the satellite
    load" rule is now a single shared predicate consumed by both the runtime
    loader and the build-time prune, so they cannot drift.

  Verified by building `Dockerfile.satellite` and starting the image: it loads all
  15 strategies + 28 collectors, runs the k8s-events executor registration without
  `ENOENT`, and reaches normal core-connection retries instead of crash-looping.

- be74b01: Drive satellite health results through the same reactive/notify path as local runs

  A satellite-detected health change previously did almost nothing on the core:
  `ingestSatelliteResult` inserted the run row and invalidated the cache, and
  stopped there. A LOCAL run additionally drives the whole reactive layer - the
  `health` entity write (which fires the ENTITY_CHANGED that automations and
  triggers key on), the state-transition record, the subscriber notification, the
  checkCompleted/checkFailed automation hooks, and the realtime signals. So a
  satellite that detected an outage fired **no notifications, no automations, no
  transition record, and no realtime signal** - satellite monitoring was
  effectively silent.

  Both paths now run through ONE shared function, `persistRunAndReact`, so a
  satellite result reacts exactly like a local one. The host binds the service
  dependencies once and hands the router a narrowed reactor, so the local and
  satellite callers cannot pass different dependencies and drift apart again
  (`ingestSatelliteResult` was itself a duplicated-and-drifted copy of the local
  persistence path - this removes the duplication that caused it). Ingest now
  splits into `processSatelliteResult` (evaluate assertions, strip ephemeral
  fields, resolve the check name) plus the shared reactive path.

  Also fixed: a satellite collector's transport error is now annotated as
  `_collectorError` on the stored result, matching a local run - the satellite
  previously dropped that annotation.

  Coverage: added tests that a satellite result is routed through the shared
  reactor with its processed payload (guarding against a silent regression back
  to insert-only), and extracted the satellite's `executeAssignment` into a
  testable module with tests for custom-field template expansion, probe-measured
  timings, the `_collectorError` annotation, and the strategy-not-loaded path.

- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/healthcheck-common@1.19.0
  - @checkstack/satellite-common@0.11.0
  - @checkstack/k8s-events-common@0.1.1
  - @checkstack/healthcheck-execution@0.35.0
  - @checkstack/script-packages-backend@0.4.6
  - @checkstack/backend-api@0.34.1
  - @checkstack/logstream-common@0.4.1
  - @checkstack/telemetry-common@0.1.1
  - @checkstack/tracestream-common@0.1.1
  - @checkstack/metricstream-common@0.2.1

## 0.8.0

### Minor Changes

- 6c8b36b: New Kubernetes events source (`k8s-events.k8s-events`): an interval-pull
  source that lists cluster events from the modern `events.k8s.io/v1` API
  (request shapes verified against the official Kubernetes API reference)
  and ingests them as log records - Warning events as warnings, with the
  event's reason/note as the body and the regarding-object identity,
  reporting controller, and a stable `k8s.event.uid` in the attributes.
  Auth is a service-account bearer token (encrypted at rest, resolved
  just-in-time on satellites); namespace, fieldSelector and labelSelector
  scope the pull. Time-window pulls overlap slightly by design
  (`lookbackSeconds`), so rare duplicates are possible and documented -
  the stable event identity enables future dedupe. Supports satellite
  execution via a statically-linked pull executor.

  `maxEventsPerPull` caps EMITTED in-window records (the list API returns
  events roughly oldest-first, so the scan pages past out-of-window
  backlog to reach recent events); the scan itself is bounded by a
  40-page budget, and a busy cluster that exhausts it yields a partial
  window with an operator warning (core and satellite) recommending a
  namespace or fieldSelector, while a server that pages forever without
  items fails as a transport error.

- 6c8b36b: Prometheus scraping now runs on the telemetry platform as the pull source
  type `metricstream.prometheus-scrape` - the canonical reference for
  external source types. Existing scrape targets are migrated in place: a
  guarded cross-schema data migration copies every target into
  `telemetry_sources` (bindings, interval, satellite assignment, state), and
  a one-shot re-keys encrypted bearer tokens under the platform's secret
  store; `${{ secrets.NAME }}` references pass through unchanged. The
  per-stream Sources tab keeps one UX: the platform's sources section.

  Parity and correctness details: the telemetry pull seam gains optional
  `onRunFailure`/`onRunRecovery` health hooks (invoked with the stored
  consecutive-failure count on both core-scheduled and satellite-reported
  runs), which the scrape source type uses to keep emitting the
  `scrape_failing` important event exactly when three consecutive
  failures are crossed - once per outage episode, as before the
  migration. Satellite execution honors the instance's own `timeoutMs`
  (previously hard-capped at the platform's 30s default), resolves
  just-in-time secrets fresh per run so a rotated `${{ secrets.NAME }}`
  reference takes effect on the next scrape, and shares one
  size/series-capped response reader with the core path. The bearer
  re-key pass isolates per-source failures so one broken source cannot
  stall the rest, and a satellite still configured with the removed
  `CHECKSTACK_SATELLITE_SCRAPE` env var logs an explicit startup warning.
  Telemetry listener sources additionally only bind on the DEFAULT
  instance, so a namespaced secondary instance (PR preview) can never
  race the primary for listener ports.

  BREAKING CHANGES (platform is BETA): metricstream's private source
  extension point (`metricSourceExtensionPoint`) and the scrape-target CRUD
  procedures, schemas, and UI are REMOVED outright - manage scrape targets
  as telemetry sources instead. The satellite `scrape` capability
  (`CHECKSTACK_SATELLITE_SCRAPE`) is removed; satellites execute Prometheus
  scrapes through the `telemetry-pull` capability
  (`CHECKSTACK_SATELLITE_TELEMETRY_PULL`) via the statically-linked pull
  executor - update satellite deployment env accordingly. The legacy
  `metric_scrape_targets` table is DROPPED in the same release: plugin
  migrations run in dependency order, so the platform's promotion migration
  is guaranteed to precede metricstream's drop, and the bearer re-key
  one-shot now also deletes each migrated internal secret after re-keying
  it, leaving no orphans.

- 6c8b36b: Add the `telemetry-pull` capability to the satellite agent: satellite-bound
  telemetry pull-source instances execute at the edge. The agent receives a
  per-satellite instance config (secrets excluded - fetched just-in-time per
  field over the authenticated socket and cached only between config pushes),
  schedules one timer per instance with a concurrency cap, runs the source
  type's statically-linked `SatellitePullExecutor`, drops records for unbound
  signals, forwards batches for binding-authorized re-ingestion on core, and
  mirrors per-instance run status. A source type with no executor registered in
  this satellite build reports a per-instance status error instead of failing.
  Advertised via `CHECKSTACK_SATELLITE_TELEMETRY_PULL`.
- 6c8b36b: Tracestream health checks and satellite forwarding:

  - New reader-only OBSERVABILITY health strategy (`tracestream`) with two
    collectors: `trace-window` (windowed span/trace totals, error counts,
    error rate per minute, seconds since last span) and the repeatable
    `operation-latency` (per service/operation `p95Ms`/`avgMs`/`maxMs` and
    error rate; the window p95 merges the minute buckets' t-digest states
    before computing the percentile). The check editor gets
    stream/service/operation dropdowns via shared resolver constants.
  - Fast-path re-evaluation: a flush that persists error spans enqueues the
    affected checks ahead of schedule (pod-local debounce + deterministic
    cluster-wide job id), and a new `error_spike` important event records
    trailing-average error spikes at most once per stream per 10 minutes.
  - Satellite trace forwarding: satellites with
    `CHECKSTACK_SATELLITE_TRACE_RECEIVERS=1` expose local `/v1/traces`
    (OTLP protobuf + JSON) and `/ingest/traces` (native) receivers; spans
    ride the new `tracestream` telemetry-channel wire schema (ISO dates,
    decimal-string nanosecond timestamps) and re-enter the core through a
    satellite capability handler that verifies the forwarded `cktr_` token
    with the same authenticator as direct pushes and re-clamps span times
    against the core clock before feeding the identical ingest pipeline.

### Patch Changes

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

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/telemetry-common@0.1.0
  - @checkstack/backend-api@0.34.0
  - @checkstack/healthcheck-common@1.18.0
  - @checkstack/k8s-events-common@0.1.0
  - @checkstack/logstream-common@0.4.0
  - @checkstack/metricstream-common@0.2.0
  - @checkstack/tracestream-common@0.1.0
  - @checkstack/otlp-wire@0.1.1
  - @checkstack/ingest-utils@0.2.0
  - @checkstack/common@0.23.0
  - @checkstack/script-packages-backend@0.4.5
  - @checkstack/satellite-common@0.10.1
  - @checkstack/secrets-common@0.3.3

## 0.7.2

### Patch Changes

- Updated dependencies [56af572]
  - @checkstack/logstream-common@0.3.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/common@0.22.0
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/ingest-utils@0.1.0
  - @checkstack/metricstream-common@0.1.0
  - @checkstack/otlp-wire@0.1.0
  - @checkstack/satellite-common@0.10.0
  - @checkstack/script-packages-backend@0.4.4
  - @checkstack/secrets-common@0.3.2

## 0.7.1

### Patch Changes

- Updated dependencies [099045f]
  - @checkstack/logstream-common@0.2.0

## 0.7.0

### Minor Changes

- 4568dcc: Satellite telemetry forwarding, agent side + the logstream core handler.

  `@checkstack/satellite` gains the local telemetry receivers and the metric
  scraper, each behind its capability env flag and forwarding into the ONE
  credit-window telemetry client (nothing touches the health-result path):

  - HTTP receivers on one port (`CHECKSTACK_SATELLITE_RECEIVER_PORT`, default 4318) when `CHECKSTACK_SATELLITE_LOG_RECEIVERS=1`: OTLP logs `/v1/logs`,
    native logs `/ingest`, OTLP metrics `/v1/metrics`, native metrics
    `/ingest/metrics`. The agent parses with the shared parsers, requires a
    `ckls_`/`ckms_`-SHAPED token (401 otherwise) and answers 202 after buffering;
    it does not (cannot) verify the token - the core handler does, so a
    core-rejected token is a documented "202-then-drop" surfaced as a counted
    drop.
  - A TCP/TLS syslog listener when `CHECKSTACK_SATELLITE_SYSLOG=1`
    (`CHECKSTACK_SATELLITE_SYSLOG_PORT` + `_TLS_CERT`/`_TLS_KEY`/`_HOST`), reusing
    the shared RFC 6587 framer + RFC 5424 parser and forwarding lines grouped by
    the token each message carried.
  - A metric-scrape scheduler when `CHECKSTACK_SATELLITE_SCRAPE=1`: consumes the
    `metric-scrape` capability config the core pushes (the targets bound to this
    satellite), reconciles one interval timer per target, and runs an SSRF-guarded
    scrape executor (same `resolveAndValidateHost` egress guard, timeout, size cap,
    and `capScrapeSeries` shaping as the core reconciler), forwarding datapoints
    and per-target status. Concurrent scrapes are capped (default 4); a transport
    failure is reported as `lastError` (never a metric).

  `@checkstack/logstream-backend` registers the "logstream" satellite capability
  handler against `satelliteCapabilityExtensionPoint`: it verifies each forwarded
  group's `ckls_` token with the existing ingest authenticator (revocation
  intact), re-clamps timestamps against the core clock, re-applies the stream's
  severity `valueMap`, and feeds the SAME ingest pipeline the HTTP endpoints use.
  Ack semantics mirror HTTP - a token rejection is terminal (dropped + counted);
  a whole-batch saturation that wrote nothing is retryable (safe, nothing was
  buffered); any partial accept is terminal so a resend never double-writes.

  `@checkstack/logstream-common` gains the shared `satellite-relay` wire contract
  (`SatelliteLogLine`/`SatelliteLogBatch` + `toWireLogLine`) used by both the
  agent receivers and the core handler.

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

- d00e099: Make a catalog System's free-form `metadata` (custom fields) genuinely usable
  end to end, mirroring how Environment custom fields already work. Previously a
  System's `metadata` column was writable but nothing consumed it - it did not
  surface in templating, could not be set via GitOps, and had no UI editor, so
  models (and users) had no way to understand what it was for.

  Now a system's custom fields are surfaced everywhere an environment's already
  are:

  - **Config templating**: a system's fields render as
    `{{ system.metadata.<key> }}` in templatable health-check config (e.g. an
    HTTP URL). They are namespaced under `.metadata` so a field named `id`/`name`
    can never shadow the structural `{{ system.id }}` / `{{ system.name }}`.
  - **Satellites**: the fields ride the satellite assignment
    (`SatelliteAssignment.systemMetadata`) so satellite runs template
    `{{ system.metadata.<key> }}` identically to local runs.
  - **UI**: the System editor gains a free-form key/value custom-fields editor
    (extracted into a shared `CustomFieldsEditor` used by both the System and
    Environment editors).
  - **GitOps**: the `System` kind accepts optional `spec.fields`, replaced on
    every reconcile (same shape as the `Environment` kind).
  - **Script collectors**: inline TS collectors read `context.system.metadata`
    (SDK editor types updated), and shell collectors get one
    `CHECKSTACK_SYSTEM_<FIELD>` env var per field, mirroring
    `CHECKSTACK_ENV_<FIELD>`. A field that normalizes to a reserved name
    (`CHECKSTACK_SYSTEM_ID`/`_NAME`) is now skipped with a warning rather than
    clobbering the built-in; the same reserved-name guard was added to the
    environment shell-env builder (previously a custom field named `id`/`name`
    could shadow the structural var).
  - **Editor autocomplete/preview**: the health-check editor offers
    `{{ system.metadata.<key> }}` completions and previews their values when a
    concrete system is in context.

  The AI assistant is corrected on two fronts:

  - The catalog create/update-system (and create-environment) tool schemas now
    `.describe()` their `metadata` field, so a model knows it is free-form custom
    fields that surface in templating - not a tagging/labeling mechanism - and
    should only set keys the user explicitly asks for.
  - A new "Acting on requests" chat system-prompt rule tells the assistant to
    perform a requested change via its tool instead of deflecting to a manual
    GitOps/UI how-to, and to name the missing permission when a tool is genuinely
    unavailable. (This entry also covers the regenerated docs index reflecting the
    updated GitOps/templating docs.)

  State & scale: a system's metadata continues to live solely in the
  `catalog.systems.metadata` Postgres column and is read via the existing
  `getSystem` RPC, so every pod reads the same value. The satellite assignment
  carries a per-dispatch snapshot for the duration of that run (ephemeral,
  re-read on the next dispatch), not a second source of truth. No new table or
  migration.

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

- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [d00e099]
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/ingest-utils@0.1.0
  - @checkstack/logstream-common@0.1.0
  - @checkstack/metricstream-common@0.1.0
  - @checkstack/otlp-wire@0.1.0
  - @checkstack/satellite-common@0.10.0
  - @checkstack/backend-api@0.33.0
  - @checkstack/common@0.22.0
  - @checkstack/script-packages-backend@0.4.4
  - @checkstack/secrets-common@0.3.2

## 0.6.6

### Patch Changes

- @checkstack/healthcheck-common@1.16.2
- @checkstack/script-packages-backend@0.4.3
- @checkstack/backend-api@0.32.1
- @checkstack/satellite-common@0.9.6

## 0.6.5

### Patch Changes

- Updated dependencies [bd41130]
  - @checkstack/backend-api@0.32.0
  - @checkstack/script-packages-backend@0.4.2
  - @checkstack/healthcheck-common@1.16.1
  - @checkstack/satellite-common@0.9.5

## 0.6.4

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/healthcheck-common@1.16.0
  - @checkstack/backend-api@0.31.1
  - @checkstack/satellite-common@0.9.4
  - @checkstack/script-packages-backend@0.4.1

## 0.6.3

### Patch Changes

- Updated dependencies [8aae4e2]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [d0eddc9]
- Updated dependencies [d0eddc9]
- Updated dependencies [8aae4e2]
- Updated dependencies [d0eddc9]
- Updated dependencies [f93ee7a]
  - @checkstack/healthcheck-common@1.15.0
  - @checkstack/common@0.22.0
  - @checkstack/backend-api@0.31.0
  - @checkstack/script-packages-backend@0.4.0
  - @checkstack/satellite-common@0.9.3
  - @checkstack/secrets-common@0.3.2

## 0.6.2

### Patch Changes

- Updated dependencies [390d9cf]
- Updated dependencies [fc64fad]
- Updated dependencies [9d30324]
  - @checkstack/backend-api@0.30.0
  - @checkstack/healthcheck-common@1.14.0
  - @checkstack/script-packages-backend@0.3.24
  - @checkstack/satellite-common@0.9.2

## 0.6.1

### Patch Changes

- Updated dependencies [c55d7c6]
- Updated dependencies [c55d7c6]
  - @checkstack/healthcheck-common@1.13.0
  - @checkstack/common@0.21.0
  - @checkstack/backend-api@0.29.1
  - @checkstack/satellite-common@0.9.1
  - @checkstack/script-packages-backend@0.3.23
  - @checkstack/secrets-common@0.3.1

## 0.6.0

### Minor Changes

- faf98f5: Security: config secrets (health-check strategy/collector credentials such as
  SSH passwords, DB credentials, HTTP auth, and integration connection
  credentials) ride ONE shared, domain-agnostic extraction channel instead of
  being stored as plaintext or re-implemented per plugin.

  New primitive and shared service:

  - `configSecret({ id })` (in `@checkstack/backend-api`) declares an
    extraction-channel secret keyed by a STABLE `id`, independent of field name or
    position, so renaming or reordering a field never orphans its value. Use it
    (not `configString({ "x-secret": true })`) for any credential whose config is
    relayed to a satellite, projected to AI, or diffed by GitOps. `validateSecretIds`
    rejects, at plugin registration, an `x-secret` field with no `id`, a duplicate
    `id`, or a secret nested in an un-keyable container (array / record / tuple /
    map) - so a mis-keyable schema fails boot rather than at run time.
  - `ConfigSecretChannel` (in `@checkstack/secrets-backend`) is the single
    extract / inflate / collect / redact / merge / delete / prune implementation.
    Health-checks and integration connections both BIND it to their own scope
    (marker prefix + internal-secret key layout); neither re-implements the walk.

  Lifecycle (both bindings):

  - **Write**: an inline value is extracted into the encrypted internal secret
    store; the stored config keeps only an opaque marker. `${{ secrets.NAME }}`
    references are stored verbatim and resolve through the active backend (local
    or Vault) at run time.
  - **Read**: configuration and connection reads strip `x-secret` values and
    internal markers while keeping `${{ secrets.NAME }}` references visible; the
    AI `getConfigurations` tool and create/update responses are redacted too. A
    value never reaches a browser or an AI model context.
  - **Run**: the core executor inflates markers/references in memory just before
    the client is built. Satellites receive markers only and fetch values
    just-in-time over the authenticated WS channel, per run, never persisted, then
    fail CLOSED if any marker/reference survives resolution.
  - **No orphan**: clearing a secret, removing a field/collector, swapping an
    inline value for a reference, updating a connection, or deleting a
    configuration/connection deletes the now-unreferenced internal secret. Cleanup
    is schema-free (scans markers by prefix) and best-effort on delete, so it works
    even when the owning plugin is uninstalled and never blocks a delete.
  - **Forged-marker safe**: extract/inflate key each internal secret by the
    SCHEMA leaf's stable `id`, never by an id parsed out of a stored marker string,
    so a crafted marker can never resolve or delete another scope's secret.

  Health-checks additionally get an idempotent, advisory-locked backfill that
  moves pre-existing plaintext values into the internal store, and per-config-id
  locking so concurrent writers across pods can never leave a dangling marker.
  Integration connection credentials keep their released `__connref__:` marker
  prefix and key layout (id equals the flat field name), so existing stored
  connections are byte-compatible.

  BREAKING CHANGES:

  - Configuration and connection reads no longer include `x-secret` field values
    (clients must treat blank-on-save as keep-existing; the bundled editors
    already do).
  - Satellites must be upgraded together with the core: an old satellite cannot
    resolve the markers a new core stores, so its credentialed checks fail until
    upgraded.

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/backend-api@0.29.0
  - @checkstack/secrets-common@0.3.0
  - @checkstack/common@0.20.0
  - @checkstack/healthcheck-common@1.12.0
  - @checkstack/satellite-common@0.9.0
  - @checkstack/script-packages-backend@0.3.22

## 0.5.21

### Patch Changes

- Updated dependencies [e819276]
  - @checkstack/backend-api@0.28.0
  - @checkstack/script-packages-backend@0.3.21

## 0.5.20

### Patch Changes

- @checkstack/backend-api@0.27.1
- @checkstack/satellite-common@0.8.14
- @checkstack/script-packages-backend@0.3.20

## 0.5.19

### Patch Changes

- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [0d912a3]
  - @checkstack/common@0.19.0
  - @checkstack/backend-api@0.27.0
  - @checkstack/satellite-common@0.8.13
  - @checkstack/script-packages-backend@0.3.19

## 0.5.18

### Patch Changes

- Updated dependencies [defb97b]
  - @checkstack/common@0.18.0
  - @checkstack/backend-api@0.26.1
  - @checkstack/satellite-common@0.8.12
  - @checkstack/script-packages-backend@0.3.18

## 0.5.17

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/backend-api@0.26.0
  - @checkstack/satellite-common@0.8.11
  - @checkstack/common@0.17.0
  - @checkstack/script-packages-backend@0.3.17

## 0.5.16

### Patch Changes

- @checkstack/script-packages-backend@0.3.16

## 0.5.15

### Patch Changes

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/script-packages-backend@0.3.15
  - @checkstack/backend-api@0.25.0
  - @checkstack/common@0.17.0
  - @checkstack/satellite-common@0.8.10

## 0.5.14

### Patch Changes

- Updated dependencies [2ec8f64]
  - @checkstack/backend-api@0.24.1
  - @checkstack/script-packages-backend@0.3.14

## 0.5.13

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/backend-api@0.24.0
  - @checkstack/script-packages-backend@0.3.13
  - @checkstack/satellite-common@0.8.9

## 0.5.12

### Patch Changes

- Updated dependencies [d2077bd]
  - @checkstack/backend-api@0.23.0
  - @checkstack/common@0.16.0
  - @checkstack/satellite-common@0.8.8
  - @checkstack/script-packages-backend@0.3.12

## 0.5.11

### Patch Changes

- @checkstack/script-packages-backend@0.3.11

## 0.5.10

### Patch Changes

- Updated dependencies [6005271]
  - @checkstack/backend-api@0.22.0
  - @checkstack/script-packages-backend@0.3.10
  - @checkstack/satellite-common@0.8.7

## 0.5.9

### Patch Changes

- @checkstack/script-packages-backend@0.3.9
- @checkstack/backend-api@0.21.7
- @checkstack/satellite-common@0.8.6

## 0.5.8

### Patch Changes

- @checkstack/script-packages-backend@0.3.8

## 0.5.7

### Patch Changes

- @checkstack/backend-api@0.21.6
- @checkstack/satellite-common@0.8.5
- @checkstack/script-packages-backend@0.3.7

## 0.5.6

### Patch Changes

- @checkstack/script-packages-backend@0.3.6

## 0.5.5

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
  - @checkstack/backend-api@0.21.5
  - @checkstack/common@0.15.0
  - @checkstack/satellite-common@0.8.4
  - @checkstack/script-packages-backend@0.3.5

## 0.5.4

### Patch Changes

- Updated dependencies [b50916d]
  - @checkstack/backend-api@0.21.4
  - @checkstack/script-packages-backend@0.3.4

## 0.5.3

### Patch Changes

- @checkstack/backend-api@0.21.3
- @checkstack/common@0.14.1
- @checkstack/satellite-common@0.8.3
- @checkstack/script-packages-backend@0.3.3

## 0.5.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/backend-api@0.21.2
  - @checkstack/satellite-common@0.8.2
  - @checkstack/script-packages-backend@0.3.2

## 0.5.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/backend-api@0.21.1
  - @checkstack/satellite-common@0.8.1
  - @checkstack/script-packages-backend@0.3.1

## 0.5.0

### Minor Changes

- 9dcc848: Layered OS-level script sandbox, secure and fail-closed by default (epic #247).

  Script and shell health checks and the `run_shell` / `run_script` automation actions now run inside a layered OS-level sandbox by default. The sandbox lives in `core/backend-api/src/script-sandbox/` (the single source of truth) and is enforced inside the shared runners, so it applies wherever a job runs.

  Layers:

  - Resource caps (CPU / memory / PID / FD / file-size, via `prlimit` on capable Linux; ESM JS-heap cap via `--max-old-space-size`; portable wall-clock timeout) and an OOM-safe streaming output cap.
  - Privilege drop via a NON-ROOT supervisor model: the shipped images run the supervisor as non-root uid `65532`, so every sandboxed script inherits non-root and can never be host-root; filesystem + network confinement is delivered by ROOTLESS `bwrap`/`nsjail` via unprivileged user namespaces. `enforced.privilege` is truthful (true only when the child cannot run as host-root). Runners no longer pass `uid`/`gid` to `Bun.spawn` (a silent no-op and a forward-compat hazard).
  - Filesystem isolation (`scratch-only` / `scratch-plus-ro`) confining the child to its per-run scratch dir over a read-only base; the interpreter path is RO-bound so the runtime execs, and `TMPDIR` is pinned to the in-namespace tmpfs.
  - Network egress control: `deny` (routeless loopback-only netns), `allowlist` (real plumbed egress via macvlan OR rootless slirp4netns + an in-kernel nftables filter), and an always-on metadata / link-local block (`169.254.0.0/16`, `fe80::/10`, `fc00::/7`). No-blackhole invariant: `enforced.network` is never true when egress is actually severed or unfiltered; unpluggable egress degrades to surfaced host net.
  - Per-run fork-bomb containment via RLIMIT*NPROC inside the fresh per-run user+PID namespace; a centralized forbidden-env denylist (`LD_PRELOAD`, `LD_LIBRARY_PATH`, `DYLD*_`, `NODE*OPTIONS`, `BUN*_`, caller `PATH` overrides).
  - A validated tuned seccomp profile (`deploy/seccomp/checkstack-userns.json`) and a live `clone(CLONE_NEWUSER|CLONE_NEWNET)` capability probe (not the static sysctl), shipped by default in both Dockerfiles, `docker-compose.yml`, and `deploy/k8s/checkstack-sandbox.yaml`.

  Global policy and operator surface:

  - The global sandbox policy lives in ONE durable row owned by `script-packages` (its `ConfigService` row in shared `plugin_configs`). A single process-wide provider serves every runner; the two script plugins no longer register competing providers. A dedicated admin-only `script-sandbox.manage` permission gates both reading and writing the policy. New `getSandboxPolicy` / `setSandboxPolicy` endpoints and a Settings -> Script Sandbox admin UI (`enabled`, `onUnavailable`, network/filesystem/privilege modes, allow list, metadata block, resource caps). The startup capability/readiness log is emitted in-process by `script-packages-backend` (no fragile init-order RPC self-loop), and on a host that cannot enforce a layer a one-time startup warning explains the two local-dev paths (Docker, or set the global policy to `degrade`).
  - Satellite relay: the WS protocol carries the resolved policy in the `authenticated` message and a `sandbox_policy` push-on-change; a satellite caches the last relayed policy and resolves every run through it.

  BREAKING CHANGES (platform in BETA, shipped as minor):

  - Scripts run sandboxed by default. The shipped global default is FAIL-CLOSED (`onUnavailable: "fail"`): when a requested layer cannot be enforced the run is REFUSED (clean `exitCode: -1`, never an unsandboxed spawn) rather than silently degrading. Deployments on hosts that cannot enforce a layer (no bubblewrap, user namespaces blocked, no `/proc` unmask) must run the official images with the documented runtime flags (the bundled seccomp profile + `systempaths=unconfined`, or k8s `procMount: Unmasked`), or set the global policy to `degrade`. On macOS / restricted containers the strong layers degrade to the portable subset and are surfaced per run.
  - Default network posture is deny-egress (`allowlist` with an empty allow list, which resolves to the routeless `deny` path). Scripts calling external endpoints fail until those destinations are allowlisted in the global default. The always-on metadata / link-local block applies even under looser modes.
  - The per-action / per-check `sandbox` config override and the transport `ScriptRequest.sandbox` field are removed; policy is global-only, so an automation/check author can no longer weaken the sandbox on their own item. Stored configs carrying a stray `sandbox` key are tolerated (stripped on parse).
  - The shared runners' `run()` no longer accepts a `sandbox` option; callers rely on the global policy provider.
  - A satellite fails closed (most restrictive profile) until it receives the first relayed policy; a relay-read failure or an older core keeps it fail-closed. A relay failure can never loosen a satellite's sandbox.

  State and scale: the global policy is a single durable Postgres row read identically on every pod. Capability detection is per-process, deterministic from the host kernel, and surfaced per run via the `EffectiveSandbox` report (a Linux pod and a macOS satellite may legitimately differ). `CHECKSTACK_SANDBOX_UID/GID` and macvlan addressing are genuinely per-host infrastructure, surfaced per run, not the queryable policy. The satellite's policy cache is satellite-local transport state. No new pod-local current-state.

  This is a beta minor.

### Patch Changes

- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/backend-api@0.21.0
  - @checkstack/common@0.13.0
  - @checkstack/script-packages-backend@0.3.0
  - @checkstack/satellite-common@0.8.0

## 0.4.1

### Patch Changes

- Updated dependencies [a57f7db]
  - @checkstack/backend-api@0.20.0
  - @checkstack/script-packages-backend@0.2.1

## 0.4.0

### Minor Changes

- 270ef29: Satellite-side script-package reconciliation over the WS channel.

  - `satellite-common`: WS request/reply messages for pulling the manifest +
    blobs from core (`request_script_package_manifest` /
    `request_script_package_blob` -> `script_package_manifest` /
    `script_package_blob`).
  - `satellite-backend`: the WS handler answers those requests from the
    script-packages store (satellites pull from core, never the registry).
  - `@checkstack/satellite`: the client gains request/reply plumbing + a
    `SatelliteScriptPackages` manager that reuses the Phase 2 reconciler
    (`reconcileToHash` + `createReconcileFsDeps`) over the WS transport. It
    reconciles on a `refresh_script_packages` push and on the
    assignment-carried hash (startup / reconnect backstop), pulls only missing
    blobs (delta), materializes via `bun install --offline`, atomically flips
    `current`, reports sync state back, and degrades cleanly (error state, no
    stale tree, no registry access) when a blob can't be fetched. Reconciles
    are serialized + coalesced + idempotent.

- 270ef29: Secrets platform Phase 3: just-in-time secret delivery to satellites + source-side masking, and central-execution injection for healthcheck collectors.

  - New satellite WS messages `request_run_secrets` / `run_secrets`: just
    before a satellite runs a collector that declares a `secretEnv`, it asks
    core for that collector's resolved env; core resolves ONLY the secrets the
    collector's OWN persisted assignment declares (least-privilege — the
    satellite cannot choose) and replies with the env map (or a clear error).
    The satellite injects it memory-only for the run and drops it on
    completion. Secrets never ride the persisted assignment and never touch
    disk.
  - Source-side masking: the satellite runs `maskSecrets` over the collector's
    stdout/stderr/result/error using the run's delivered values BEFORE the
    result leaves the satellite (defense in depth).
  - `CollectorStrategy.execute` gains an optional `secretEnv`. The
    inline-script and shell collectors inject it into the runner
    (`process.env` / `$VAR`) and mask the values out of their output.
  - Healthcheck collectors running centrally (the queue executor) also resolve
    - inject `secretEnv` via `secretResolverRef`, closing the gap where a
      centrally-run secretEnv collector got no secrets. A missing required
      secret fails the run clearly in all paths.

### Patch Changes

- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
  - @checkstack/backend-api@0.19.0
  - @checkstack/script-packages-backend@0.2.0
  - @checkstack/satellite-common@0.7.0

## 0.3.0

### Minor Changes

- 35bc682: feat(healthcheck): expose check + system run-context to script collectors

  Script health checks can now read which check and system a run is for.
  Previously shell scripts got only a curated env whitelist and inline
  scripts only `context.config`, so a script had no built-in way to know
  its own check name or the system it was checking.

  - `@checkstack/backend-api`: new `CollectorRunContext` type
    (`{ check: { id, name, intervalSeconds }, system: { id, name } }`) and
    an optional `runContext` param on `CollectorStrategy.execute`. Optional,
    so existing collector implementations are unaffected.
  - Shell-script collector: injects reserved `CHECKSTACK_CHECK_ID`,
    `CHECKSTACK_CHECK_NAME`, `CHECKSTACK_CHECK_INTERVAL_SECONDS`,
    `CHECKSTACK_SYSTEM_ID`, `CHECKSTACK_SYSTEM_NAME` env vars (user-supplied
    `env` still wins on collision).
  - Inline-script collector: exposes `context.check` and `context.system`
    alongside `context.config`; the inline-script editor now types them for
    autocomplete.
  - Shell editors (health-check collectors and automation shell actions) now
    also suggest the user's own `env` (JSON) keys as `$NAME` completions, via
    the new exported `customShellEnvVars` helper. Keys that aren't valid shell
    identifiers are omitted.
  - Fix: the Typefox `CodeEditor` captured a stale `onChange` at editor start,
    so editing one `DynamicForm` field reverted sibling fields changed since
    mount (e.g. typing in a shell `script` field wiped an unsaved `env` value,
    or deleted a sibling automation action added after mount). The change
    handler now routes through a ref to the current `onChange`.
  - Fix: focusing a JSON editor threw "LanguageStatusService.addStatus is not
    supported" because the standalone service set omitted `ILanguageStatusService`.
    That one service is now registered via `serviceOverrides`.
  - Fix: the automation trigger card nested a `<Badge>` (a `<div>`) inside a
    `<p>`, producing a `validateDOMNesting` warning. Switched the wrapper to a
    `<div>`.
  - Local runs (`queue-executor`) and satellite runs both populate the
    context. `SatelliteAssignment` (and the `getAssignmentsForSatellite`
    RPC output) gained optional `configName` / `systemName` so the metadata
    reaches satellite-side execution; `HealthCheckService` resolves the
    system name via the catalog client.

  BREAKING CHANGE: `createHealthCheckRouter` now requires a `catalogClient`
  option (used to resolve system names for satellite assignments). Update
  call sites to pass the catalog RPC client.

### Patch Changes

- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
  - @checkstack/common@0.12.0
  - @checkstack/backend-api@0.18.0
  - @checkstack/satellite-common@0.6.0

## 0.2.11

### Patch Changes

- @checkstack/backend-api@0.17.1
- @checkstack/satellite-common@0.5.3

## 0.2.10

### Patch Changes

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/backend-api@0.17.0
  - @checkstack/satellite-common@0.5.2

## 0.2.9

### Patch Changes

- Updated dependencies [a06b899]
- Updated dependencies [a06b899]
  - @checkstack/backend-api@0.16.0
  - @checkstack/satellite-common@0.5.1

## 0.2.8

### Patch Changes

- Updated dependencies [1909a61]
- Updated dependencies [b33fb4d]
  - @checkstack/backend-api@0.15.3

## 0.2.7

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/satellite-common@0.5.0
  - @checkstack/backend-api@0.15.2

## 0.2.6

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [f6f9a5c]
  - @checkstack/common@0.9.0
  - @checkstack/satellite-common@0.4.0
  - @checkstack/backend-api@0.15.1

## 0.2.5

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/backend-api@0.15.0
  - @checkstack/common@0.8.0
  - @checkstack/satellite-common@0.3.2

## 0.2.4

### Patch Changes

- Updated dependencies [302cd3f]
  - @checkstack/backend-api@0.14.1
  - @checkstack/common@0.7.0
  - @checkstack/satellite-common@0.3.1

## 0.2.3

### Patch Changes

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/backend-api@0.14.0
  - @checkstack/satellite-common@0.3.1

## 0.2.2

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/satellite-common@0.3.0
  - @checkstack/backend-api@0.13.1

## 0.2.1

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/backend-api@0.13.0
  - @checkstack/satellite-common@0.2.1

## 0.2.0

### Minor Changes

- 26d8bae: Distributed satellite health checks and Assignment IDE page

  **Satellite System**

  - New `satellite-backend`, `satellite-common`, `satellite-frontend`, and `satellite` agent packages for distributed health check execution
  - WebSocket-based satellite connectivity with authentication, heartbeats, and live configuration push
  - Satellite management UI with create dialog, status badges, and list page

  **Live Configuration Updates**

  - Added `assignmentChanged` hook to `healthcheck-backend` for cross-plugin communication
  - `satellite-backend` subscribes to assignment changes and pushes config updates to connected satellites in real-time

  **Assignment IDE Page**

  - Replaced the 1028-line modal-based `SystemHealthCheckAssignment` component with a full-page IDE layout
  - New modular components: `AssignmentTree`, `GeneralPanel`, `ThresholdsPanel`, `RetentionPanel`, `ExecutionPanel`
  - Added unassign capability and sorted assignment lists for stable ordering

  **Shared IDE Primitives**

  - Extracted `IDETreeNode`, `IDETreeSection`, `IDEStatusBar`, `IDELayout` to `@checkstack/ui` for cross-plugin reuse
  - Migrated existing health check IDE editor to use shared primitives

  **Infrastructure**

  - Added `Dockerfile.satellite` for containerized satellite deployment
  - WebSocket route registry in `@checkstack/backend` and `@checkstack/backend-api`

### Patch Changes

- Updated dependencies [26d8bae]
  - @checkstack/satellite-common@0.2.0
  - @checkstack/backend-api@0.12.0
