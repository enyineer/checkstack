---
title: "Collector Plugin Development"
description: "Build collector plugins that extract domain-specific metrics through any compatible health check strategy transport."
---

## Overview

Collectors extend health check strategies by providing additional diagnostic metrics collection. While strategies handle **transport connectivity** (SSH, HTTP, SQL, etc.), collectors handle **domain-specific data extraction** through those transports.

**Key Separation:**
| Component | Responsibility | Example |
|-----------|----------------|---------|
| **Strategy** | Establish connection, provide transport client | SSH strategy connects to server |
| **Collector** | Use transport client to gather metrics | CPU collector runs commands via SSH |

This separation allows any collector to work with any compatible transport - CPU metrics can be collected over SSH, HTTP services can be checked via the HTTP transport, etc.

## Architecture

```mermaid
flowchart LR
    subgraph Strategy ["Transport Strategy"]
        A[createClient] --> B[TransportClient]
    end
    subgraph Collector ["Collector"]
        C[execute] --> D[CollectorResult]
    end
    B --> C
```

1. **Platform Executor** calls the strategy's `createClient({ config, signal })` to establish a connection
2. **Collectors** receive the connected `TransportClient` via their `execute()` method
3. **Results** are stored in `metadata.collectors[<instance id>]` with `_collectorId` metadata

### Collector Instance Identification

Each collector instance in a health check configuration has a unique UUID. When results are stored:

```typescript
// In metadata.collectors:
{
  "550e8400-e29b-41d4-a716-446655440000": {
    "_collectorId": "collector-hardware.cpu",  // Type identifier for schema linking
    "usagePercent": 45.2,
    "loadAvg1m": 0.15
  },
  "6ba7b810-9dad-11d1-80b4-00c04fd430c8": {
    "_collectorId": "collector-hardware.cpu",  // Same type, different instance
    "usagePercent": 32.8,
    "loadAvg1m": 0.08
  }
}
```

This allows multiple collectors of the same type to coexist without data collision.

### Naming each instance (`describeInstance`)

A collector with `allowMultiple = true` MUST implement `describeInstance`, so two instances of it never read alike in the run detail tabs, the rule groups, the failure headline and the AI run tools. It is pure and cheap (no IO) and receives the instance's config and, when the run completed, its result; either can be absent (a stored run of an older shape, a transport failure). Return `undefined` when nothing identifies the instance: the platform then uses the collector label and numbers duplicates in config order (`Pattern occurrence #2`).

```typescript
import { z } from "zod";
import { quoteInstanceValue, urlForInstanceName } from "@checkstack/healthcheck-backend-api";

describeInstance({ config }: { config: RequestConfig | undefined; result: RequestResult | undefined }) {
  const url = urlForInstanceName({ url: config?.url }); // no credentials, no query string
  return config && url ? `${config.method} ${url}` : undefined;
}
```

Helpers in `@checkstack/healthcheck-backend-api`: `quoteInstanceValue` (one line, clipped, in typographic quotes), `firstScriptLine` (a script's or query's first comment, else its first line of code) and `urlForInstanceName`. Never put a secret into the name: names are computed on read from the CURRENT check config and shown to everyone who can read the run. The healthcheck backend clips a name to 80 characters.

A collector whose name comes from a value that only NEWER runs store in the result (a log pattern's template) implements `resolveInstanceText` too: the platform asks it ONCE per explanation with every instance's current config, so the value is looked up in a single batch. An old run whose result lacks it then reads by its real pattern instead of `Pattern occurrence #2`. Return one text per config, in order; a collector whose config already names the instance (a URL, a service) does not need it. If the configured instance was since removed, there is no config to resolve and the numbered name stays.

### Naming what only the settings know (`describeResult`)

Some results have fields no contract can list: a multi-step request stores `steps.check_out.statusCode`, and only the config knows that step is called "Check out". Implement `describeResult` to put such fields, and the item's own error, in words. It runs when a run is read, with the current config, so runs of older releases read the same.

```ts
describeResult({ config, fields, error }) {
  return {
    fields: fields.flatMap(({ field }) => {
      const step = config?.steps.find((candidate) => field === `steps.${candidate.id}.statusCode`);
      return step ? [{ field, label: "Status code", part: step.name }] : [];
    }),
    ...(error ? { error: { text: error } } : {}),
  };
}
```

Answer the fields you can name and leave out the rest. A key of the config or the result must never appear in the answer.

`scripts/run-explanation.test.ts` fails when an `allowMultiple` collector has no `describeInstance`, and when any labeled assertable field of any collector's result contract would be explained in its raw key instead of its label.

### Naming the instances (`instanceNoun`)

Every collector declares `instanceNoun: { singular, plural }`, the plain word for one thing it collects ("request", "metric", "query"). The problem story counts failing instances with it ("4 of 5 requests failed their checks"); when a check mixes collectors with different nouns the headline says "items". It is required, so a collector that omits it does not compile.

```ts
instanceNoun: {
  singular: "request",
  plural: "requests",
},
```

### Contributing story links (`storyLinks`)

A strategy or collector may implement the optional `storyLinks` hook to add "where to look next" links to the problem story (`HealthStoryLink`, from `@checkstack/healthcheck-backend-api`). The first `primary` link wins as the story's primary action; "Open check" is then shown as related. The metricstream, logstream and tracestream strategies contribute "Open stream" this way. The platform always adds the catalog system as a related link.

## CollectorStrategy Interface

The health-check contracts live in `@checkstack/healthcheck-backend-api` (nothing is re-exported from `@checkstack/backend-api`), so a collector plugin lists `"@checkstack/healthcheck-backend-api": "workspace:*"` in its `package.json`.

```typescript
import type {
  CollectorResultContract,
  Text,
  TransportClient,
  TransportPluginRef,
} from "@checkstack/common";
import type {
  AggregatedResultShape,
  CollectorAggregate,
  CollectorResult,
  HealthCheckMergeResultParams,
  VersionedAggregated,
} from "@checkstack/healthcheck-backend-api";

interface CollectorStrategy<
  TClient extends TransportClient<unknown, unknown>,
  TConfig = unknown,
  TResult = Record<string, unknown>,
  TAggregatedFields extends AggregatedResultShape = AggregatedResultShape
> {
  /** Unique identifier for this collector */
  id: string;

  /** Human-readable name (the `label` of every registry definition) */
  label: Text;

  /** Optional description */
  description?: Text;

  /** Transport refs of the strategies this collector supports (typed by TClient) */
  supportedPlugins: ReadonlyArray<TransportPluginRef<TClient>>;

  /** Capability flags the strategy must advertise for this collector to be offered */
  requiresCapabilities?: ReadonlyArray<string>;

  /** Allow multiple instances per health check config (default: false) */
  allowMultiple?: boolean;

  /** Grade a run with the contract's default rules when the entry has no rules */
  defaultRulesWhenUnruled?: boolean;

  /** The name of one instance in a run; required in practice with allowMultiple */
  describeInstance?(params: { config: TConfig | undefined; result: TResult | undefined }): string | undefined;

  /** Words for result fields that depend on this instance's config */
  describeResult?(params: {
    config: TConfig | undefined;
    result: Record<string, unknown>;
    fields: ReadonlyArray<{ field: string; jsonPath?: string }>;
    error?: string;
  }): CollectorResultWords;

  /** Collector configuration schema with versioning */
  config: Versioned<TConfig>;

  /** Per-execution result schema (with x-chart-* metadata) */
  result: Versioned<TResult>;

  /** What rules may check (see "Assertable fields") */
  resultContract: CollectorResultContract<TResult>;

  /** What one entry is called ("query" / "queries") */
  instanceNoun: CollectorInstanceNoun;

  /** Aggregated result fields for bucket storage */
  aggregatedResult: VersionedAggregated<TAggregatedFields>;

  /** Execute the collector using the provided transport client */
  execute(params: {
    config: TConfig;
    client: TClient;
    pluginId: string;
    /** Aborted when the run's hard timeout fires (optional to honor) */
    signal?: AbortSignal;
  }): Promise<CollectorResult<TResult>>;

  /**
   * Optional semantic validation that needs live data (e.g. a metric's type).
   * Runs in `validateConfiguration` / `healthcheck.propose` after the strict
   * schema parse; paths are relative to the collector config. A throw is
   * treated as "no verdict", never as an invalid config.
   */
  validateConfig?(params: {
    config: TConfig;
    strategyConfig: Record<string, unknown>;
  }): Promise<Array<{ path: Array<string | number>; message: string }>>;

  /** Incrementally merge a new run into the aggregated result */
  mergeResult(
    params: HealthCheckMergeResultParams<
      CollectorAggregate<TAggregatedFields>,
      TResult
    >,
  ): CollectorAggregate<TAggregatedFields>;
}
```

Pass `typeof myAggregatedFields` as the fourth generic, so `mergeResult({ existing, run })` is checked against the fields `aggregatedResult` declares.

A collector can also guard against creating a second check for the same target with the optional `checkDuplicate`:

```ts
checkDuplicate?(params: {
  config: TConfig;
  strategyConfig: Record<string, unknown>;
  /** Set when validating an edit, so a check never collides with itself. */
  existingConfigurationId?: string;
}): Promise<{ path: Array<string | number>; message: string } | undefined>;
```

`validateConfiguration` (and so `healthcheck.propose` and the UI preview) reports the issue at `collectors.<n>.config.<path>`, and `createConfiguration` and `createAndAssign` reject the same draft with `CONFLICT` before writing anything. A throw is ignored (no verdict). `updateConfiguration` is guarded too when the edit changes the strategy config or the collectors; the check passes `existingConfigurationId`, so a check never collides with itself.

The check and the write are atomic. A collector that guards a duplicate also implements `duplicateKey({ config, strategyConfig })` (the identity, e.g. `<streamId>:<patternId>`); create and update take a transaction-scoped Postgres advisory lock per key (`withDuplicateLock`) around "check, then write", so two concurrent requests, on any pod, cannot both pass the check: the second waits, sees the first and gets `CONFLICT`. Collectors without a key take no lock. No schema change is needed. The log-stream `pattern-occurrence` collector uses it to allow one alert per pattern.

Use `validateConfig` only for rules a zod schema cannot express because they need data the schema cannot see. Keep structural rules (required-together fields, enums, ranges) in the config schema, where the editor and GitOps also enforce them. The metric-window collector's "`increase` on a gauge" rule is the reference example.

### Generic Parameters

| Parameter | Description |
|-----------|-------------|
| `TClient` | Transport client type (e.g., `SshTransportClient`, `HttpTransportClient`) |
| `TConfig` | Collector configuration schema type |
| `TResult` | Per-execution result type |
| `TAggregatedFields` | Aggregated result type for bucket storage |

### Requiring strategy capabilities

A collector that only works on some strategies of a transport (a SQL-only feature, say) declares `requiresCapabilities`: the names of capability flags the strategy must advertise as truthy in its `capabilities`. The collector is offered only on strategies where every listed flag is set; without the field it is offered on every strategy of a supported plugin.

```ts
export class QueryCollector implements CollectorStrategy<SqlTransportClient, QueryConfig> {
  supportedPlugins = [sqlTransportPlugin];
  // Offered only on strategies that declare `capabilities = { satellite: true, ... }`.
  requiresCapabilities = ["satellite"];
  // ...
}
```

Collectors inherit the shared `RegistryDefinition` metadata (`docsUrl`, `order`, `deprecated`, `stability`, `since`, `keywords`, `capabilities`); it travels on the collector DTOs.

## Multi-step collectors

A collector that carries its own checks (the multi-step HTTP request keeps assertions on each step) can derive rules from its config instead of asking the user to repeat them. Four optional members of `CollectorStrategy` support this; all are used by `healthcheck-http.flow`.

```ts
class MyFlowCollector implements CollectorStrategy<MyClient, MyConfig, MyResult, typeof fields> {
  // Rules graded by the stock evaluator ahead of the entry's stored rules.
  // `config` is the entry AS STORED (read it defensively); `result` is the raw
  // run result, so a step that never ran contributes no rule.
  compileAssertions({ config, result }: { config: unknown; result: Record<string, unknown> }) {
    return compileRules({ config, skipped: skippedStepsOf(result) });
  }

  // How the rules above already ended, by rule id. Needed when `execute` masks
  // sensitive values in its own result: a rule on such a value can only be
  // graded on the original, so the state reported here wins.
  settledRuleStates({ config, result }: { config: unknown; result: Record<string, unknown> }) {
    return statesOf({ config, result });
  }

  // "Run up to this step" in Test now: cut the draft config after `stepId`.
  limitToStep({ config, stepId }: { config: MyConfig; stepId: string }): MyConfig {
    return { ...config, steps: config.steps.slice(0, indexOf(config.steps, stepId) + 1) };
  }

  async execute({ registerSecretValue }: { registerSecretValue?: (value: string) => void }) {
    // A value learned mid-run (an extracted token) joins the run's secrets, so
    // it is masked from stored results, captures and messages. Mask your own
    // output at the source too: a satellite run passes no masker.
    registerSecretValue?.(token);
    return { result };
  }

  // ... the required members of a collector
}
```

A collector whose result means something without any rule of the user (a push ping reports success or failure itself) sets `defaultRulesWhenUnruled = true`: an entry without rules is then graded by the `defaults` of its result contract. `decidingRules` in `@checkstack/healthcheck-common` is the one place that combines derived, written and default rules, for a run, for **Test now** and for the editor's live grading, so the three cannot disagree.

A result field that exists only for rules to read (raw per-step responses) is declared `x-ephemeral` (never stored) and `x-uncaptured` (not shown in the run capture). `x-uncaptured` without `x-ephemeral` is rejected by a guard test, because it would store the raw field.

An editor field for a list of steps is declared with `field.custom(kind)` and a kind from `defineFieldKind`; the HTTP flow's kind is `httpStepsKind` in `@checkstack/healthcheck-http-common`. A frontend contributes a renderer through `FieldRendererSlot`; without one the form shows the JSON editor.

## Transport failure vs assertable metric (MUST follow)

> [!IMPORTANT]
> A collector MUST fail (set `CollectorResult.error`, or throw) **only when the
> transport itself failed** - i.e. the probe could not complete. It MUST NOT
> fail because a successfully-received application result was "not what you
> hoped". This is a hard rule for every collector.

The run executor turns a collector's outcome into a health status like this:

- The collector **threw**, or returned a non-empty `error` field => the run is
  treated as a **transport failure** and short-circuits to `unhealthy` before
  assertions run.
- The collector returned a `result` with no `error` => **transport success**.
  The run's health is then decided by the user's **assertions** against the
  result fields. With no assertions the run is `healthy`, unless the collector
  sets `defaultRulesWhenUnruled`: then the default rules of its result contract
  decide.

So `error` is reserved for "the probe could not complete". Everything the
server actually told you is a **metric the user asserts on**.

### Structured failures (`CollectorFailure`)

`CollectorResult.error` is `string | CollectorFailure`. Return a bare message
for a simple failure, or a `CollectorFailure` when you know more about why the
probe could not complete. The structure does not widen what counts as a
failure: it is still reserved for transport failures only.

```ts
import {
  collectorErrorMessage,
  type CollectorFailure,
} from "@checkstack/healthcheck-backend-api";

const failure: CollectorFailure = {
  message: "Connection refused by db.internal:5432",
  kind: "refused", // "timeout" | "refused" | "unreachable" | "tls" | "protocol" | "config" | "spawn" | "aborted" | any string
  stage: "connect", // the transport stage it stopped in
  retryable: true,
};

return { result, error: failure };

// Read the human message of either form:
collectorErrorMessage({ error: failure }); // "Connection refused by db.internal:5432"
```

### What counts as a transport failure

Set `error` / throw ONLY for these:

- Connection refused, host unreachable, DNS resolution failure.
- TCP / TLS connect failure, or a TLS **handshake that cannot complete**.
- Timeout / aborted request; the probe could not finish.
- A protocol-level error that prevented getting a result at all.
- A process / script that could not be spawned.
- A configuration error that prevents the probe from running (e.g. an invalid,
  un-renderable URL, or an input that fails a security guard).

### What is an assertable metric (NEVER fail the collector)

Record these in `result` and let assertions decide health:

| Strategy | Assertable metric (NOT a failure) |
|----------|-----------------------------------|
| HTTP | `statusCode` / `statusText` - a 404 or 500 is a **completed** request |
| gRPC | the health `status` enum / `serving` - `NOT_SERVING` is a completed RPC |
| SQL (MySQL/Postgres) | `rowCount` - 0 rows is a successful query |
| SSH / Script | `exitCode` / `success` - a non-zero exit is a completed command |
| TLS | `daysRemaining`, `valid`, `isSelfSigned` - the handshake still completed |
| Redis / RCON | the returned value - an unexpected value is a completed command |
| Jenkins | `offlineNodes`, build results, queue depth - the API call succeeded |

A metric merely looking "abnormal" must NEVER fail a collector either -
abnormality is handled by assertions and, separately, by the anomaly engine.

### The transport stage

When the transport fails, the run records WHERE it stopped as
`metadata.transport = { stage, message }`, with `stage` one of `dns`,
`connect`, `tls`, `request`, `response` (`describeTransportFailure` in
`@checkstack/backend-api` classifies the thrown error, and a `CollectorFailure.stage` names it directly). The result viewer turns
it into a step list (`transportStageSteps` in `@checkstack/common`): the stages
before the failure are `ok`, the failed one is `failed`, the rest
`notReached`, with the raw error kept. Such a run's verdict is
`transportFailure`, never `failed`, so a user can tell "the server answered
badly" from "the probe never got an answer". Throw (or set `error`) with the
original error so the stage can be classified; do not wrap it in a generic
message.

### Example: the HTTP request collector

```typescript
async execute({ config, client }): Promise<CollectorResult<RequestResult>> {
  // A real transport failure (DNS, connect, TLS, timeout, aborted) throws out
  // of client.exec and the executor records it as a collector failure.
  const response = await client.exec({ url: config.url, method: config.method });

  // ANY received response - including 4xx/5xx - is a successful collection.
  // `success` is just a metric (2xx/3xx); do NOT set `error` on a non-2xx.
  const success = response.statusCode >= 200 && response.statusCode < 400;

  return {
    result: {
      statusCode: response.statusCode,
      statusText: response.statusText,
      success,
      // ...
    },
    // No `error` here: let "statusCode equals 200" (or "equals 404") decide.
  };
}
```

To make a check unhealthy on a 404, the user adds an assertion like
`statusCode equals 200`; to make a check that WANTS a 404 green, they add
`statusCode equals 404`. The collector stays out of that decision.

## Environment templating in connection and target fields

Free-text connection and target fields support `{{ … }}` templating, so one
config covers many environments. A field opts in by declaring
`configString({ "x-templatable": true })`; the executor renders it PER
environment (after the secret pass, before the strategy client build and the
collector `execute`) against a fixed context:

- `{{ environment.<key> }}` - the resolved environment's custom fields.
- `{{ check.id }}` / `{{ check.name }}` / `{{ check.intervalSeconds }}`.
- `{{ system.id }}` / `{{ system.name }}`.
- `{{ system.metadata.<key> }}` - the system's own custom fields, namespaced
  under `.metadata` so a field cannot shadow `system.id` / `system.name`.

An undefined reference renders to an empty string (the engine runs with
`strict: false`), so a required target field can render EMPTY - for example an
env-less run that references `{{ environment.host }}`.

### Fields that support templating

| Strategy | Templatable fields |
|----------|--------------------|
| HTTP | `url`, header values, `body` |
| TLS | `host`, `servername` |
| TCP | `host` |
| Ping | `host` |
| gRPC | `host`, `service` |
| MySQL | `host`, `database`, `user`, `query` |
| Postgres | `host`, `database`, `user`, `query` |
| SSH | `host`, `username`, `command` |
| Redis | `host`, `args` |
| RCON | `host`, `command` |
| DNS | `hostname`, `nameserver` |
| Jenkins | `url` (`baseUrl`), `jobName` |
| Container | `endpoint`, `container` |

Secret fields (passwords, tokens, keys) are NEVER templatable - the load guard
`assertNoSecretTemplatableConflict` rejects a field marked both secret and
templatable, because secrets and templates are resolved in separate passes.
Script collectors (shell / inline-TS) use `$ENV` / typed context, not `{{ }}`.

### MUST: validate the rendered value (post-render config-error guard)

> [!CAUTION]
> A required target field that renders EMPTY must be treated as a **transport
> failure** (a configuration error that prevents the probe), NEVER a silent
> healthy result. Because a `{{ }}` template is not a valid concrete value, any
> store-time validation (a `.url()`, a `.min(1)` that would reject the template)
> moves to a POST-RENDER check.

Re-validate the concrete rendered value where it is consumed, mirroring the HTTP
`renderedUrlSchema` precedent:

- **Strategy connection fields** (host, database, user, endpoint, base URL):
  validate in `connect` and **throw** on an empty / invalid render.
  Throwing there is the strategy's transport-failure mechanism, and any
  SSRF / egress guard already runs on the RENDERED host because rendering
  happens before `connect`.
- **Collector target fields** (query, command, hostname, jobName, container):
  validate in `execute` and **return** a `CollectorResult` with a populated
  `error` on an empty render.

```ts
// Strategy: reject an empty rendered host (transport failure).
const renderedHostSchema = z.string().trim().min(1);
const host = renderedHostSchema.safeParse(validatedConfig.host);
if (!host.success) {
  throw new Error(
    `Rendered host is empty: ${JSON.stringify(validatedConfig.host)}. ` +
      `Check the {{ environment.* }} templating for this environment.`,
  );
}
```

Optional fields (SNI `servername`, gRPC `service`, DNS `nameserver`, Redis
`args`) are marked templatable but are NOT non-empty-guarded: an empty render is
a legitimate "unset".

## Assertion outcomes and analytics

Assertions are the user's grading of a completed collection (see the
transport-vs-metric rule above). The platform records every assertion's outcome
on each run and folds pass/fail tallies into the aggregates, so a check's
assertion history charts the same way its metrics do. The contract lives in
[`healthcheck-common/src/assertion-analytics.ts`](https://github.com/enyineer/checkstack/blob/main/core/healthcheck-common/src/assertion-analytics.ts);
a collector author does not implement any of this, but understanding the shapes
helps when reading stored results.

### Per-run outcomes

Each run stores structured outcomes on the collector entry inside
`result.metadata.collectors`, under the reserved `_assertions` key:

```ts
interface AssertionOutcome {
  key: string;        // canonical identity (see below)
  field: string;
  jsonPath?: string;
  operator: string;
  value?: string;     // expected, stringified (absent for value-less operators)
  passed: boolean;
  actual?: string;    // observed value, stringified and truncated to 200 chars
  message?: string;   // failure detail (absent when passed)
}
```

The legacy `_assertionFailed` (the first failure string) is still written for
backward compatibility with pre-feature readers.

### The assertion key

An assertion's identity is a canonical JSON tuple of
`[field, jsonPath, operator, value]`, produced by `computeAssertionKey` and
reversible with `parseAssertionKey`. This key is how a series is tracked over
time: editing any of those four parts starts a **new** series (the old one stops
accruing), while two identical assertions collapse into one. Because the key is
parseable, a historical series stays displayable even after the assertion that
configured it was edited away.

### Per-bucket counts

Aggregates carry per-assertion pass/fail counts under the platform-owned,
**top-level** `assertions` key of `aggregatedResult` - a sibling of
`collectors`, never nested inside it, so a strategy's or collector's aggregated
merger can never see or mangle it:

```ts
// aggregatedResult.assertions
type BucketAssertionStats = {
  [collectorEntryUuid: string]: {
    [assertionKey: string]: { passCount: number; failCount: number };
  };
};
```

These counts are maintained across **every** aggregation path: the realtime
hourly fold, on-read raw-tier normalization, bucket re-merge, and the daily
retention rollup. They are additive, and are the only `aggregatedResult` content
that survives the daily rollup (see
[Data management](/checkstack/developer-guide/backend/healthchecks/data-management/)).

### Where assertions are evaluated

Locally-executed runs evaluate assertions in the run executor on the core.
Satellite-executed runs are evaluated **at ingest on the core**, inside
the satellite check bridge - the satellite never evaluates assertions, so this
works for every satellite version with no wire change. A satellite-reported
`healthy` run is downgraded to `unhealthy` when an assertion fails, and ephemeral
result fields (for example raw HTTP bodies) are stripped after evaluation.

> [!NOTE]
> Buffered satellite results are evaluated against the check configuration that
> is current at ingest time, not at execution time - a config change during a
> satellite's offline window applies to the buffered runs it later flushes.

### Assertable fields (the result contract)

A collector declares the fields a rule may read EXPLICITLY, in its result
contract (`resultContract`, built with `defineCollectorResult` from
`@checkstack/common`). A result field that is not declared is not a rule
target. Each entry names a top-level result field, a sentence-case label, a
`symptom` (see below), a kind (`number`, `duration`, `bytes`, `percent`, `string`, `enum`, `boolean`,
`json`, `list`) and an optional unit:

```ts
const requestResultSchema = z.object({
  statusCode: z.number(),
  responseTimeMs: z.number(),
  body: z.string().optional(),
});

export const requestResultContract = defineCollectorResult({
  schema: requestResultSchema,
  assertable: {
    statusCode: { label: "Status code", symptom: "returned an unexpected status code", kind: "number" },
    responseTimeMs: { label: "Response time", symptom: "responded too slowly", kind: "duration", unit: "ms" },
    body: { label: "Response body", symptom: "returned an unexpected body", kind: "json" },
  },
  defaults: [{ field: "statusCode", operator: "lessThan", value: 400, expectedType: "number" }],
});
```

The declaration is typed from the result schema: a key that is not a result
field, a kind that does not fit the field's type, or a default rule on a field
that is not declared assertable does not compile. Where a rule's field is
known statically (tests, seeded checks), author it with `contract.rule({ ... })`
so an undeclared field is a compile error too; `AssertableFieldOf<typeof contract>`
is the union of the declared fields.

### The `symptom` phrase (required)

Every assertable field declares a `symptom`: a short predicate, lower-case with
no trailing period, that finishes the sentence "item ...". When an
assertion on the field fails, the problem story reads it back: "4 of 5 items in
Centrifugo stopped receiving samples". Omitting it does not compile, and
`scripts/collector-result-contracts.test.ts` fails when a phrase is empty, ends
with a period, starts upper-case or only repeats the label.

```ts
secondsSinceLastSample: {
  label: "Time since last sample",
  symptom: "stopped receiving samples",
  kind: "duration",
  unit: "s",
},
```

## The health-check problem story

When a check goes unhealthy, `core/healthcheck-backend` builds a `ProblemStory`
from the run (`buildHealthProblemStory` in `problem-story.ts`, driven by
`explainRun`) and hands it to the problems platform with the report:

- **Headline**: names the check and what broke ("4 of 5 items in Centrifugo &
  scrape targets stopped receiving samples", or "Website is down: connection
  refused").
- **Groups**: one per failing rule (collector plus rule key), whose title is the
  rule's `symptom`. Items that break the same rule share a group; a different
  rule on the same items makes a second group.
- **Items**: one per collector entry. The label is the entry's own name
  (`describeInstance`, for example `up{job="centrifugo"}`), the context is the
  collector's display name. Entries that pass the same rule appear as `ok`.
- **Facts**: the failing field's human label, its current value with unit, and
  what was expected.
- **Links**: the check (subject and "Open check") and the stored run. The
  `healthcheck` link namespace is resolved by `core/healthcheck-frontend`.

Ids are stable across runs (collector entry id, plus a hash of the rule key for
groups), so the platform can show what changed since the problem opened.

## Display names for collectors, check types and result fields

`core/healthcheck-frontend` owns three display-name namespaces. Render ids with
`<DefinitionName namespace="..." id="..." />` and never as text:

| Namespace | Id | Shows |
| --- | --- | --- |
| `collector` | qualified collector id | the collector's display name ("Metric window") |
| `healthCheckStrategy` | qualified strategy id | the check type's display name ("HTTP") |
| `resultField` | `<collectorId>::<field>` (`resultFieldId`) | the field's label ("Time since last sample") |

All three read the open `getDefinitionNames` procedure (names only, never
configuration). `core/healthcheck-frontend/src/no-raw-ids.guard.test.ts` fails
when the frontend derives a label from a collector id or falls back to a raw
id as a name.

At run time, one validator (`validateAssertionSet`, wrapped by
`validateCollectorAssertions` in healthcheck-backend) checks every rule against
the contract: the field must be declared, the operator must fit the field's kind
(`operatorsForKind`), a JSONPath is only allowed on a `json` or `list` field,
and patterns and values must be valid. `validateConfiguration`, and so the
editor, the `healthcheck.propose` dry run, the GitOps `Healthcheck` kind and the
create and update paths, all run it and report every issue with its path and
the fix.

```ts
// Valid rules for the HTTP request collector
[
  { field: "statusCode", operator: "equals", value: 200 },
  { field: "body", jsonPath: "$.status", operator: "equals", value: "ok" },
]
```

Keep assertable fields top-level, because the run executor reads
`result[field]`. `scripts/collector-assertable-paths.test.ts` (part of
`bun run test:forms`) fails when a registered collector declares no assertable
field, declares a field missing from its served result schema, declares a kind
that does not fit the field's type, or ships default rules the validator
rejects.

## Transport Clients

Each transport strategy provides a specific client interface:

| Protocol | Client Type | Command/Request | Result |
|----------|-------------|-----------------|--------|
| **SSH** | `SshTransportClient` | `string` (shell command) | `SshResult` |
| **HTTP** | `HttpTransportClient` | `HttpRequest` | `HttpResponse` |
| **PostgreSQL** | `PostgresTransportClient` | `SqlQueryRequest` | `SqlQueryResult` |
| **Redis** | `RedisTransportClient` | `RedisCommand` | `RedisCommandResult` |

Collectors declare compatibility via `supportedPlugins`, listing each strategy's transport ref (`defineTransportPlugin<TClient>`, see [strategies](/checkstack/developer-guide/backend/healthchecks/strategies/#declaring-the-transport)). The ref carries the client type, so listing a strategy whose client the collector does not accept is a compile error:

```typescript
import {
  sshTransportPlugin,
  type SshTransportClient,
} from "@checkstack/healthcheck-ssh-common";

export class CpuCollector implements CollectorStrategy<SshTransportClient, CpuConfig> {
  supportedPlugins = [sshTransportPlugin];
  // ...
}
```

## Config bounds and descriptions

Strategy and collector configs are the AI-facing and GitOps-facing surface, so every field is described and every string, number, array and record is bounded. Take the limits from `@checkstack/backend-api` (`MAX_HOSTNAME_CHARS`, `MAX_URL_CHARS`, `MAX_IDENTIFIER_CHARS`, `MAX_CREDENTIAL_CHARS`, `MAX_PEM_CHARS`, `MAX_PATH_CHARS`, `MAX_COMMAND_CHARS`, `MAX_SCRIPT_CHARS`, `MAX_TIMEOUT_MS`, ...) and cap a `z.record` with `maxEntries`. Templated fields only need `.max()`: the stored template is not a valid URL until it is rendered.

```ts
const configSchema = z.object({
  host: configString({ "x-templatable": true })
    .max(MAX_HOSTNAME_CHARS)
    .describe("Hostname. Supports templating."),
  timeout: z.number().int().min(100).max(MAX_TIMEOUT_MS).default(5000)
    .describe("Timeout in milliseconds (100 to 600000)"),
});
```

Add a test that runs `auditConfigBounds({ schema })` for each config schema; it returns one issue per missing description or bound and must return an empty list.

## Schema Definitions

### Configuration Schema

Define what the collector needs to run:

```typescript
const cpuConfigSchema = z.object({
  includeLoadAverage: z
    .boolean()
    .default(true)
    .describe("Include 1m, 5m, 15m load averages"),
  includeCoreCount: z
    .boolean()
    .default(true)
    .describe("Include number of CPU cores"),
});
```

### Result Schema with Chart Metadata

Use `healthResultNumber`, `healthResultString`, etc. from `@checkstack/healthcheck-common` to annotate fields for auto-chart generation:

```typescript
import { healthResultNumber } from "@checkstack/healthcheck-common";

const cpuResultSchema = z.object({
  usagePercent: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "CPU usage",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
  }),
  loadAvg1m: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Load (1m)",
    "x-anomaly-enabled": false,
  }).optional(),
  coreCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "CPU cores",
    "x-anomaly-enabled": false,
  }).optional(),
});
```

### Chart Metadata Keys

These keys are valid on both per-run (`healthResult*`) and aggregated
(`aggregated*`) result fields.

| Key | Required | Description |
|-----|----------|-------------|
| `x-chart-type` | ✅ | Chart type: `line`, `bar`, `pie`, `counter`, `gauge`, `boolean`, `text`, `status` |
| `x-chart-label` | Optional | Human-readable label (defaults to field name) |
| `x-chart-unit` | Optional | Unit suffix (e.g., `ms`, `%`, `bytes`) |
| `x-chart-priority` | Optional | Tile sort weight in the auto-generated chart grid; lower renders earlier. Fields without one default to `100`, so a headline metric (e.g. `responseTime: 10`) leads without every field needing a weight. |
| `x-chart-good-direction` | Optional | Which direction of change is an improvement, `"up"` or `"down"` - used to color trend indicators (`"down"` for latency, `"up"` for a success rate). |
| `x-chart-true-label` | Optional | Prose for a boolean field's `true` value wherever it surfaces in text, e.g. `"successful"` so a dominance chip reads "Usually successful (98%)" instead of "Usually true". Falls back to a humanized form of the field name. |
| `x-chart-false-label` | Optional | Counterpart for `false`, e.g. `"failing"`. |

> [!IMPORTANT]
> The health check editor's **rule editor** does not read these chart
> annotations: its field picker, operators, units and default rules come from
> the collector's result contract (`defineCollectorResult({ assertable,
> defaults })`). Declare a sentence-case `label`, a `kind` and a `unit` there,
> so a rule reads "Response time is less than 500 ms" in the editor, the
> failure message and the AI dry-run summary alike.

> [!TIP]
> When `x-chart-good-direction` is unset, the frontend falls back to
> `x-anomaly-direction`: `higher-is-better` reads as `"up"` and
> `lower-is-better` reads as `"down"`. A field with neither renders neutral
> trends. Set `x-chart-good-direction` explicitly for a chartable metric that
> has no anomaly detection, or to override the anomaly-derived default.

```typescript
const cpuAggregatedFields = {
  avgUsagePercent: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg CPU usage",
    "x-chart-unit": "%",
    "x-anomaly-enabled": false,
    "x-chart-priority": 10, // leads the collector's tile group
    "x-chart-good-direction": "down", // lower CPU is the improvement
  }),
};
```

### Aggregated Result Schema

For bucket-level summaries:

```typescript
import {
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
} from "@checkstack/healthcheck-backend-api";

const cpuAggregatedFields = {
  avgUsagePercent: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg CPU usage",
    "x-chart-unit": "%",
    "x-anomaly-enabled": false,
  }),
  usageRange: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "CPU usage range",
    "x-chart-unit": "%",
    "x-anomaly-enabled": false,
  }),
};

const aggregatedResult = new VersionedAggregated({
  version: 1,
  fields: cpuAggregatedFields,
});
```

## Complete example

```typescript
import { z } from "zod";
import { Versioned, defineCollectorResult } from "@checkstack/common";
import {
  VersionedAggregated,
  aggregatedAverage,
  mergeAverage,
  type InferAggregatedResult,
  type HealthCheckMergeResultParams,
  type CollectorResult,
  type CollectorStrategy,
} from "@checkstack/healthcheck-backend-api";
import { healthResultNumber } from "@checkstack/healthcheck-common";
import {
  sshTransportPlugin,
  type SshTransportClient,
} from "@checkstack/healthcheck-ssh-common";

// Configuration
const cpuConfigSchema = z.object({
  includeLoadAverage: z
    .boolean()
    .default(true)
    .describe("Include the 1 minute load average"),
});

type CpuConfig = z.infer<typeof cpuConfigSchema>;

// Result with chart annotations
const cpuResultSchema = z.object({
  usagePercent: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "CPU usage",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
  }),
  loadAvg1m: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Load (1m)",
    "x-anomaly-enabled": false,
  }).optional(),
});

type CpuResult = z.infer<typeof cpuResultSchema>;

// What a rule can check, and the rules a new check starts with
const cpuResultContract = defineCollectorResult({
  schema: cpuResultSchema,
  assertable: {
    usagePercent: { label: "CPU usage", symptom: "used too much CPU", kind: "percent" },
    loadAvg1m: { label: "Load (1m)", symptom: "had a high load average", kind: "number" },
  },
  defaults: [{ field: "usagePercent", operator: "lessThan", value: 90, expectedType: "number" }],
});

// Aggregated fields: chart metadata plus the incremental merge state
const cpuAggregatedFields = {
  avgUsagePercent: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg CPU usage",
    "x-chart-unit": "%",
    "x-anomaly-enabled": false,
  }),
};
type CpuAggregatedResult = InferAggregatedResult<typeof cpuAggregatedFields>;

// Collector implementation
export class CpuCollector
  implements
    CollectorStrategy<
      SshTransportClient,
      CpuConfig,
      CpuResult,
      typeof cpuAggregatedFields
    >
{
  id = "cpu";
  label = "CPU metrics";
  description = "Collect CPU usage over SSH.";
  instanceNoun = { singular: "CPU reading", plural: "CPU readings" };

  supportedPlugins = [sshTransportPlugin];

  config = new Versioned({ version: 1, schema: cpuConfigSchema });
  result = new Versioned({ version: 1, schema: cpuResultSchema });
  resultContract = cpuResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: cpuAggregatedFields,
  });

  async execute({
    config,
    client,
  }: {
    config: CpuConfig;
    client: SshTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<CpuResult>> {
    // Get CPU stats via SSH
    const stat1 = await client.exec("cat /proc/stat | head -1");
    await new Promise((resolve) => setTimeout(resolve, 100));
    const stat2 = await client.exec("cat /proc/stat | head -1");

    const usagePercent = this.calculateCpuUsage(stat1.stdout, stat2.stdout);
    const result: CpuResult = { usagePercent };

    if (config.includeLoadAverage) {
      const uptime = await client.exec("cat /proc/loadavg");
      const parts = uptime.stdout.trim().split(/\s+/);
      result.loadAvg1m = parseFloat(parts[0]) || undefined;
    }

    return { result };
  }

  mergeResult({
    existing,
    run,
  }: HealthCheckMergeResultParams<
    CpuAggregatedResult,
    CpuResult
  >): CpuAggregatedResult {
    return {
      avgUsagePercent: mergeAverage({
        existing: existing?.avgUsagePercent,
        value: run.metadata?.usagePercent,
      }),
    };
  }

  private calculateCpuUsage(stat1: string, stat2: string): number {
    // Parse /proc/stat and calculate usage delta
    const parse = (line: string) => {
      const parts = line.trim().split(/\s+/).slice(1).map(Number);
      const idle = parts[3] + parts[4];
      const total = parts.reduce((a, b) => a + b, 0);
      return { idle, total };
    };

    const s1 = parse(stat1);
    const s2 = parse(stat2);
    const idleDelta = s2.idle - s1.idle;
    const totalDelta = s2.total - s1.total;

    if (totalDelta === 0) return 0;
    return Math.round(((totalDelta - idleDelta) / totalDelta) * 100 * 10) / 10;
  }
}
```

## Plugin Registration

Register collectors in your plugin's `init` phase:

```typescript
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { healthCheckCollectorExtensionPoint } from "@checkstack/healthcheck-backend-api";
import { CpuCollector, MemoryCollector } from "./collectors";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        // The handle is bound to this plugin, so ids are qualified for you
        const collectors = env.getExtensionPoint(healthCheckCollectorExtensionPoint);
        collectors.register(new CpuCollector());
        collectors.register(new MemoryCollector());

        logger.info("Hardware collectors registered");
      },
    });
  },
});
```

A contribution leaves with its plugin, so `register()` returns nothing. To look collectors up from another plugin, depend on `healthcheckServices.collectorRegistry` (from `@checkstack/healthcheck-backend-api`) and call `getCollectorsForPlugin({ pluginId })`; the registry resolves qualified ids only.

> [!IMPORTANT]
> The registry automatically qualifies collector IDs with the owning plugin ID.
> A collector with `id = "cpu"` registered by the `collector-hardware` plugin becomes `collector-hardware.cpu`.

## Testing

Use protocol-isolated unit tests that mock the transport client:

```typescript
import { describe, it, expect } from "bun:test";
import { CpuCollector } from "./cpu";
import type { SshResult, SshTransportClient } from "@checkstack/healthcheck-ssh-common";

describe("CpuCollector", () => {
  const mockClient: SshTransportClient = {
    exec: async (command: string): Promise<SshResult> => {
      if (command.includes("/proc/stat")) {
        return {
          exitCode: 0,
          stdout: "cpu  100 200 300 400 50 60 70 0 0 0",
          stderr: "",
        };
      }
      if (command.includes("/proc/loadavg")) {
        return {
          exitCode: 0,
          stdout: "0.15 0.10 0.05 1/234 5678",
          stderr: "",
        };
      }
      return { exitCode: 1, stdout: "", stderr: "Unknown command" };
    },
  };

  it("collects CPU usage", async () => {
    const collector = new CpuCollector();
    const result = await collector.execute({
      config: { includeLoadAverage: true },
      client: mockClient,
      pluginId: "healthcheck-ssh",
    });

    expect(result.result.usagePercent).toBeGreaterThanOrEqual(0);
    expect(result.result.loadAvg1m).toBe(0.15);
  });
});
```

## Next steps

- [Health Check Strategy Development](/checkstack/developer-guide/backend/healthchecks/strategies/) - Transport strategy implementation
- [Result schemas with chart metadata](/checkstack/developer-guide/backend/healthchecks/strategies/#result-schemas-with-chart-metadata) - Chart metadata reference
- [Plugin Development Guide](/checkstack/developer-guide/backend/plugins/) - General plugin patterns
