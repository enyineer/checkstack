---
title: "Health Check Strategy Development"
description: "Implement health check strategy plugins that establish transport connectivity for collectors to gather metrics."
---

## Overview

Health check strategies define **transport-level connectivity** to services. Each strategy establishes a connection and provides a transport client that collectors use to gather metrics.

**Key Concepts:**

| Component | Responsibility | Example |
|-----------|----------------|---------|
| **Strategy** | Establish connection, provide transport client | SSH strategy connects to server |
| **Collector** | Use transport client to gather metrics | CPU collector runs commands via SSH |

Strategies focus on **how to connect**; collectors define **what to collect**.

## The connect pattern

Every strategy extends `HealthCheckStrategyBase` from `@checkstack/healthcheck-backend-api`. The health-check contracts (strategies, collectors, the registries and the aggregation helpers) live in that package, not in `@checkstack/backend-api`, and nothing is re-exported: a strategy plugin lists `"@checkstack/healthcheck-backend-api": "workspace:*"` in its `package.json`. `Versioned`, `configString`, `configNumber`, `secret` and the `MAX_*` limits stay in `@checkstack/backend-api`.

The base class owns `createClient({ config, signal })`: it validates the stored config with `this.config.validate()` and only then calls your protected `connect({ config, signal })` with the parsed, typed config. You implement `connect()`, which:

1. Establishes a connection to the target service from the VALIDATED config
2. Returns a `ConnectedClient<TClient>` with a close method

Do not override `createClient()`: that is how a strategy skips config validation, and the `scripts/healthcheck-strategy-base.test.ts` guard fails the build when a strategy does it (or implements the `HealthCheckStrategy` interface by hand).

The platform executor handles:
- Calling `createClient()` and measuring connection latency
- Passing the transport client to registered collectors (in parallel)
- Ensuring `close()` is called in a `finally` block and awaiting it inside a bounded teardown window (5 s, `CLIENT_CLOSE_TIMEOUT_MS`); a hung `close()` never stalls the run and never counts towards latency
- Enforcing a hard timeout around the entire execution (the timer is cleared as soon as the run settles)
- Aborting an optional `AbortSignal` when that hard timeout fires, and closing a client whose `createClient()` only resolves after the timeout

`connect` receives that signal next to the config, in the one typed object it takes. Honour it to tear down a socket, query, or session as soon as the run is abandoned; ignoring it is allowed, because the executor still calls `close()`:

```ts
import type {
  ConnectedClient,
  HealthCheckConnectParams,
} from "@checkstack/healthcheck-backend-api";

protected async connect({
  config,
  signal,
}: HealthCheckConnectParams<MyConfig>): Promise<ConnectedClient<MyTransportClient>> {
  const connection = await openConnection(config);
  signal?.addEventListener("abort", () => connection.destroy(), {
    once: true,
  });
  // close is async: the executor awaits it in a bounded teardown window.
  return { client: wrap(connection), close: async () => connection.end() };
}
```

### Why `createClient` receives `unknown`

The public `createClient({ config, signal })` takes the config as `unknown` because strategies are stored in a heterogeneous registry, and TypeScript cannot guarantee a caller passes the specialized config type (function parameters are contravariant). The base class closes that gap at runtime: it validates before `connect` runs, so `connect` is the only place your code sees the config, and it is typed.

> [!NOTE]
> At runtime the executor also migrates the stored (unversioned) config via
> `parseAssumingV1` - running the declared migration chain, then validating -
> before calling `createClient`. See
> [Versioned data system](/checkstack/developer-guide/backend/versioned-configs/).

### Declaring the transport

Each strategy plugin defines ONE transport ref with `defineTransportPlugin<TClient>` and sets it as the strategy's `transport`. Collectors list that ref in `supportedPlugins`, which is how the compiler checks that a collector accepts the client the strategy hands it:

```typescript
// transport-client.ts
import { z } from "zod";
import { defineTransportPlugin, type TransportClient } from "@checkstack/backend-api";
import { pluginMetadata } from "./plugin-metadata";

export type MyTransportClient = TransportClient<MyCommand, MyResult>;
export const myTransportPlugin = defineTransportPlugin<MyTransportClient>({
  pluginMetadata,
});
```

A transport shared by several plugins (SSH, RCON, container) lives in its shared `*-common` package (`sshTransportPlugin` in `@checkstack/healthcheck-ssh-common`).

### Class definition

```typescript
import type {
  AggregatedResultShape,
  BaseStrategyConfig,
  ConnectedClient,
  HealthCheckConnectParams,
  HealthCheckCreateClientParams,
  HealthCheckMergeResultParams,
  HealthCheckStrategy,
  InferAggregatedResult,
  StrategyTemplate,
  VersionedAggregated,
} from "@checkstack/healthcheck-backend-api";

export abstract class HealthCheckStrategyBase<
  TConfig extends BaseStrategyConfig,
  TClient extends TransportClient<never, unknown>,
  TResult = unknown,
  TAggregatedFields extends AggregatedResultShape = AggregatedResultShape,
> implements HealthCheckStrategy<TConfig, TClient, TResult, TAggregatedFields> {
  abstract id: string;
  abstract label: Text;
  declare description?: Text;
  declare icon?: LucideIconName;
  /** Open category id for UI grouping in the picker (see below) */
  declare category?: string;
  /** Label of `category` when it is not a well-known id */
  declare categoryLabel?: Text;
  /** Optional Markdown operator setup guide shown above the config fields. */
  declare setupInstructions?: Text;
  declare templates?: ReadonlyArray<StrategyTemplate>;

  /** Configuration schema with versioning */
  abstract config: Versioned<TConfig>;
  /** Optional per-run result schema */
  declare result?: Versioned<TResult>;
  /** Aggregated result fields for bucket storage */
  abstract aggregatedResult: VersionedAggregated<TAggregatedFields>;
  /** The strategy plugin's transport ref */
  abstract transport: TransportPluginRef<TClient>;

  /** Validates `config`, then calls `connect`. Do not override. */
  createClient({
    config,
    signal,
  }: HealthCheckCreateClientParams): Promise<ConnectedClient<TClient>>;

  /** Establish the connection from a VALIDATED config. */
  protected abstract connect(
    params: HealthCheckConnectParams<TConfig>,
  ): Promise<ConnectedClient<TClient>>;

  /** Incrementally merge a new run into the aggregate inferred from `aggregatedResult` */
  abstract mergeResult(
    params: HealthCheckMergeResultParams<
      InferAggregatedResult<TAggregatedFields>,
      TResult
    >,
  ): InferAggregatedResult<TAggregatedFields>;
}
```

### Category, metadata and capabilities

`category` is an open string id that groups the strategy in the picker. The well-known ids live in `StrategyCategory` of `@checkstack/healthcheck-common` (`networking`, `database`, ...) and carry a label and an order owned by the health-check plugin. Any other id is allowed: set `categoryLabel` (a `Text`) to name it, otherwise the label is derived from the id. The strategy DTO carries `category`, `categoryLabel` and `categoryOrder`; there is no closed enum. `setupInstructions` is a `Text` too, so it can be localized.

A strategy is a `RegistryDefinition`, so it inherits the shared metadata (`docsUrl`, `order`, `deprecated`, `stability`, `since`, `keywords`, `capabilities`) and that metadata travels on the DTOs. A deprecated strategy is hidden from the new-check picker, while stored checks of that kind keep working. `capabilities` is typed for strategies:

```ts
capabilities = { satellite: true, egress: true };
```

- `satellite`: the strategy runs on a satellite agent (absent means `true`).
- `egress`: the strategy probes outward over the network, so the egress policy applies (absent means `true`).

A collector can require a capability with `requiresCapabilities`; see [Collector plugin development](/checkstack/developer-guide/backend/healthchecks/collectors/#requiring-strategy-capabilities).

`label` is the type name people see in the editor, the health check list's **Type** column and the review summary ("runs an SSH check every minute"). Write it in sentence case and without "health check" (`"SSH"`, `"HTTP or HTTPS"`, `"TLS certificate"`); write `description` as a plain sentence of what the type does. Both are also served to AI agents.

### Templates (optional)

A strategy can declare `templates`: ready-made starting points the "new health
check" picker offers, such as "Website or API" for the HTTP strategy. A template
carries a label, an optional description and Lucide icon, an optional strategy
config and the collectors (by fully qualified id) the new check starts with.
`featured` places it in the picker's featured row; positions are unique across
all strategies. `getStrategies` serves the templates with the strategy's
`icon`. The guard test `scripts/strategy-templates.test.ts` checks that every
template collector is registered and supports the strategy, that template ids
are unique per strategy and that featured positions are unique.

```typescript
import type { StrategyTemplate } from "@checkstack/healthcheck-backend-api";

export class HttpHealthCheckStrategy extends HealthCheckStrategyBase</* ... */> {
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "website",
      label: "Website or API",
      description: "Request a URL and check the status code, response time and content.",
      icon: "Globe",
      featured: 1,
      collectors: [{ collectorId: "healthcheck-http.request" }],
    },
  ];
}
```

A template item can also carry `assertions`: the rules the item starts with, in the shape the editor stores. Without them the item starts with its collector's default rules.

### Templates contributed by other plugins

A plugin can offer templates for a strategy it does not own, for example a preset on top of the HTTP strategy. It registers them through `healthCheckTemplateExtensionPoint` and names the target by its qualified id (`<plugin id>.<strategy id>`); it never imports the strategy's package, so the dependency points from the specific plugin to the health-check platform.

```typescript
import { healthCheckTemplateExtensionPoint } from "@checkstack/healthcheck-backend-api";

env.getExtensionPoint(healthCheckTemplateExtensionPoint).registerTemplates({
  strategyId: "healthcheck-http.http",
  templates: [
    {
      id: "rabbitmq-alarms",
      label: "RabbitMQ alarms",
      collectors: [
        {
          collectorId: "healthcheck-http.request",
          config: { url: "http://rabbitmq.example.com:15672/api/health/checks/alarms" },
          assertions: [
            { id: "alarms-ok", field: "body", jsonPath: "$.status", operator: "equals", value: "ok" },
          ],
        },
      ],
    },
  ],
});
```

Contributed templates follow the strategy's own in `getStrategies`. A template id the strategy already uses (or an earlier contribution used) is skipped, and uninstalling the contributing plugin withdraws them. The shipped example is `plugins/healthcheck-presets-backend`.

Pass `typeof myAggregatedFields` as the fourth generic: `mergeResult({ existing, run })` is then checked against the fields `aggregatedResult` declares, so returning a field it does not declare is a compile error. Class fields that are optional use `declare` so a subclass can set them without the base overwriting them.

## Push strategies (execution: "push")

Most strategies are **pull** strategies: the platform probes the target on the check's interval. A **push** strategy is the opposite: the monitored job calls Checkstack (a cron job, a backup, a CI pipeline), and a call that does not arrive makes the check unhealthy. The built-in Push check (`healthcheck-push`) is the reference implementation.

A strategy declares this with the `execution` capability:

```ts
export class MyPushStrategy extends HealthCheckStrategyBase<MyConfig, MyClient> {
  id = "push";
  capabilities = { execution: "push" as const };
  // ...
}
```

`execution` is `"pull"` or `"push"` and defaults to `"pull"`, so every existing strategy is unchanged. Read it with `strategyExecution({ strategy })` or `isPushStrategy({ strategy })` from `@checkstack/healthcheck-backend-api`. For a push strategy the platform:

- never schedules a recurring job for it (the schedule reconciler skips it and cancels a stale job), and the executor returns before building a client, so adaptive timeouts, the slow-check classifier and its bulkhead never see it;
- refuses a satellite assignment with a clear `BAD_REQUEST` (assignments, create-and-assign and check-level defaults), and the editor hides the location pickers;
- never calls `createClient`. Implement `createObservationClient(observation)` instead: it returns the transport client that hands your collectors ONE received observation, so collectors, templating and rules run the same code as for a pulled run;
- uses `loadLastObservation({ configurationId, systemId, environmentId })` for "Test now", which grades the last received observation instead of probing.

The owning plugin records runs through the `healthcheckServices.pushRunRecorder` service (`PushRunRecorder`):

```ts
init: async ({ recorder }) => {
  // A call arrived: run the collectors against the observation.
  await recorder.recordObservedRun({ slice, observation, observedAt });
  // A call was due and never came: an unhealthy run stamped at the deadline.
  await recorder.recordMissedRun({ slice, deadline, message });
},
```

Both go through the same post-run path as a pulled run (rules, the run row, aggregates, the health entity, signals, hooks and problems). They return `undefined` and record nothing when the slice is paused or no longer assigned, and `recordMissedRun` also records nothing while the system is in a maintenance window. A `slice` is `{ configurationId, systemId, environmentId }`; `environmentId` is `null` for the env-less slice.

A push collector follows the same rule as every collector: a result the job reported (a `fail` ping) is a metric the user asserts on, never a transport error. Only a missed call is a failure of the "probe", and it is recorded by the recorder, not by a collector. Give the collector a default rule (`defineCollectorResult({ defaults })`) that turns a reported failure unhealthy.

> [!IMPORTANT]
> Detect missed calls with ONE repeatable job (`env.registerJob`), and claim an overdue slice with a single atomic statement keyed on the database clock, as `healthcheck-push-backend` does (`missed_for IS DISTINCT FROM next_deadline`). Any number of pods then produce exactly one missed run per deadline.

## Transport Clients

Each strategy provides a specific transport client interface:

| Strategy | Client Type | Command/Request | Result |
|----------|-------------|-----------------|--------|
| **SSH** | `SshTransportClient` | `string` (shell command) | `SshCommandResult` |
| **HTTP** | `HttpTransportClient` | `HttpRequest` | `HttpResponse` |
| **PostgreSQL** | `PostgresTransportClient` | `SqlQueryRequest` | `SqlQueryResult` |
| **Redis** | `RedisTransportClient` | `RedisCommand` | `RedisCommandResult` |
| **DNS** | `DnsTransportClient` | `DnsLookupRequest` | `DnsLookupResult` |

All transport clients implement the base interface:

```typescript
interface TransportClient<TCommand, TResult> {
  exec(command: TCommand): Promise<TResult>;
}
```

> [!IMPORTANT]
> `exec` MUST reject / throw (or surface an `error`) **only when the transport
> failed** - connection refused, DNS failure, a TLS handshake that cannot
> complete, a timeout, an aborted request, or a protocol-level error that
> prevented getting any result. A successfully-received but "non-OK"
> application result (an HTTP 404, a gRPC `NOT_SERVING`, a non-zero shell exit,
> a zero-row query) is **not** a transport failure - return it as a normal
> result so the collector can expose it as an assertable metric. See
> [Transport failure vs assertable metric](/checkstack/developer-guide/backend/healthchecks/collectors/#transport-failure-vs-assertable-metric-must-follow).

## Transport timings (optional)

A strategy may surface a structured per-run timing breakdown by attaching an
optional `timings` object to the `ConnectedClient` it returns. The executor
reads it after collectors finish and lifts it into the run's
`metadata.timings`, where the run-detail UI renders it as a phase waterfall.
Every field is optional and in milliseconds; populate only the phases you can
actually measure - never fabricate one.

```typescript
interface TransportTimings {
  dnsMs?: number;       // DNS resolution
  connectMs?: number;   // TCP connect (after DNS)
  tlsMs?: number;       // TLS handshake (https / secured transports)
  waitMs?: number;      // server processing / time-to-first-byte
  transferMs?: number;  // response body transfer
  processingMs?: number; // operation time for non-HTTP transports (query, RPC, exec)
}
```

Where the phases are measured depends on the transport:

- Connection-based strategies (TLS, TCP, DB, Redis, SSH, RCON) measure
  `connectMs` (and `tlsMs` where a handshake applies) in `connect` and
  `processingMs` around the operation in `exec`.
- Request-per-`exec` strategies (HTTP, DNS, gRPC, Jenkins) initialise an empty
  `timings` object in `connect` and mutate it from inside `exec`
  (last-request-wins). The HTTP probe derives the full DNS/connect/TLS/wait/
  transfer split from socket events.

```typescript
protected async connect({
  config,
}: HealthCheckConnectParams<MyConfig>): Promise<ConnectedClient<TClient>> {
  const start = performance.now();
  const connection = await openConnection(config);
  const timings: TransportTimings = {
    connectMs: Math.max(0, Math.round(performance.now() - start)),
  };
  const client: TClient = {
    async exec(request) {
      const opStart = performance.now();
      const result = await connection.run(request);
      timings.processingMs = Math.max(0, Math.round(performance.now() - opStart));
      return result;
    },
  };
  return { client, timings, close: async () => connection.end() };
}
```

A strategy with no meaningful sub-phases (ping, hardware, script) simply omits
`timings`; the run-detail UI then falls back to a coarse connection/processing
view from the legacy `connectionTimeMs`.

## Configuration Schema

Define connection parameters by extending `baseStrategyConfigSchema`. This provides the required `timeout` field with a sensible default (30 seconds). Use `configNumber` for numeric fields and `configSecret({ id })` for credential fields (`configNumber` from `@checkstack/backend-api`; `baseStrategyConfigSchema` from `@checkstack/healthcheck-backend-api`):

```typescript
import { configNumber } from "@checkstack/backend-api";
import { baseStrategyConfigSchema } from "@checkstack/healthcheck-backend-api";

export const sshConfigSchema = baseStrategyConfigSchema.extend({
  host: z.string().describe("SSH server hostname"),
  port: z.number().int().min(1).max(65535).default(22).describe("SSH port"),
  username: z.string().describe("SSH username"),
  // Credential fields use configSecret({ id }): the value is extracted into an
  // internal secret keyed by the STABLE id, so renaming the field never orphans
  // it. The id must be non-empty and unique within the schema.
  password: configSecret({ id: "password" })
    .describe("Password for authentication")
    .optional(),
  privateKey: configSecret({ id: "privateKey" })
    .describe("Private key for authentication")
    .optional(),
  // timeout is inherited from baseStrategyConfigSchema (default: 30s)
});
```

> [!NOTE]
> The `timeout` field is inherited from `baseStrategyConfigSchema` with a default of 30 seconds and a minimum of 100ms, titled **Check timeout**. You don't need to define it in your schema. A check item that has its own timeout titles it by scope (for example **Request timeout**), so the two never read as a duplicate.

Give a field a `title` (`.meta({ title: "Blocked IP ranges" })`, or `label` with the `field.*` builders) whenever the humanized key would read as jargon (`egressDenyCidrs` -> "Egress deny cidrs"). Keep the `description` precise, because agents read it as the JSON Schema description, but plain: say what the field does for the person, not how it is implemented.

### Secret Fields

Fields declared with `configSecret({ id })` flow through the platform's one
config-secret extraction channel (see
[Secrets platform](/checkstack/developer-guide/backend/secrets/#config-secret-extraction-channel-configsecret));
the strategy code itself always receives the real value in `connect` and
never has to care:

- **At rest**: an operator-typed inline value is EXTRACTED into the internal
  secret store (AES-GCM encrypted) on save; the stored configuration row
  holds only an opaque marker. A `${{ secrets.NAME }}` reference is stored
  as-is and resolves through the active secrets backend (local or Vault) at
  run time.
- **Reads**: `getConfiguration` / `getConfigurations`, the
  `createAndAssign` / create / update responses, and the AI `getConfigurations`
  tool all strip inline secret VALUES and internal MARKERS - they never reach a
  browser or an AI model context. A `${{ secrets.NAME }}` REFERENCE is kept
  verbatim (it is a pointer, not a value), so the editor shows which named
  secret a field is wired to.
- **Editor**: an `x-secret` field whose value is stored server-side reads back
  blank. A redacted read reports `configuredSecrets` (the fields that actually
  hold a value), so in edit mode a populated field shows a "a secret is stored
  - leave empty to keep it" hint (a never-set optional secret shows nothing).
  Leaving it blank on save keeps the stored value; typing a new value replaces
  it. An OPTIONAL stored secret also offers a **Clear** affordance that
  positively removes the
  stored value (it emits `SECRET_CLEAR_SENTINEL` from `@checkstack/common`,
  which the update path honors as "clear" rather than "keep existing"). An
  update deletes the internal secrets it orphans - a cleared or
  declaratively-removed field, an inline secret swapped for a reference, or a
  removed collector - so no encrypted value is left dangling. Deleting a check
  (or removing a collector) removes its internal secrets too; cleanup is
  schema-free, so it works even when the strategy or collector plugin has been
  uninstalled - a secret is never orphaned.
- **GitOps**: applies are DECLARATIVE - the authored YAML is the whole truth,
  so an omitted `x-secret` field means "not set" and is removed, not restored
  (`updateConfiguration({ mergeSecrets: false })`). Keep-existing is a UI-only
  convenience. Author gitops secrets as `${{ secrets.NAME }}` references, which
  persist as-is.
- **Unregistered plugins**: if a strategy or collector plugin is uninstalled,
  its config redacts to `{}` (fail-closed, no schema to know its secret
  fields). The editor blocks saving such a check, and the backend preserves the
  stored config rather than letting the round-tripped `{}` wipe it.
- **Runs**: the core executor inflates markers/references to real values in
  memory just before `createClient`. A satellite receives assignments with
  markers only and fetches the values just-in-time over its authenticated
  WebSocket channel, per run, never persisting them.
- **Concurrency**: an update serializes its read-modify-write-prune per config
  id under a cluster-wide advisory lock, so two writers to the same check (e.g.
  a UI edit racing a GitOps reconcile) cannot delete each other's just-written
  secret. Secret fields nested in a discriminated/plain union or an
  array-of-objects are redacted, merged, and extracted exactly like flat
  fields, and each collector's secrets resolve through its own schema
  independent of the strategy's.
- Never logged.

## Result Schemas with Chart Metadata

Use `healthResultNumber`, `healthResultString`, etc. from `@checkstack/healthcheck-common` to annotate fields for auto-chart generation. **Always use `healthResultSchema()` for result schemas** - this enforces the use of factory functions at compile-time:

```typescript
import {
  healthResultBoolean,
  healthResultNumber,
  healthResultString,
  healthResultSchema,
} from "@checkstack/healthcheck-common";

const sshResultSchema = healthResultSchema({
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connected",
  }),
  connectionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Connection time",
    "x-chart-unit": "ms",
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
  }).optional(),
});
```

### Chart Types

| Type | Use Case | Best For |
|------|----------|----------|
| `line` | Time series data | Latencies, response times |
| `bar` | Distributions | Status code counts |
| `counter` | Single numeric values | Counts, totals |
| `gauge` | Percentages (0-100) | Success rates |
| `boolean` | True/false indicators | Connected state |
| `text` | String display | Version info |
| `status` | Error/warning badges | Error messages |
| `pie` | Category distribution | Status code breakdown |

## Aggregated Result Schema

For bucket-level summaries during retention processing:

```typescript
const sshAggregatedSchema = healthResultSchema({
  avgConnectionTime: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
  }),
  successRate: healthResultNumber({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
  }),
  errorCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
  }),
});
```

## Complete Example

```typescript
import { Client } from "ssh2";
import {
  Versioned,
  configSecret,
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/backend-api";
import {
  HealthCheckStrategyBase,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  aggregatedCounter,
  baseStrategyConfigSchema,
  mergeAverage,
  mergeRate,
  mergeCounter,
  type ConnectedClient,
  type HealthCheckConnectParams,
  type HealthCheckMergeResultParams,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultNumber,
  healthResultString,
  healthResultSchema,
} from "@checkstack/healthcheck-common";
import { pluginMetadata } from "./plugin-metadata";

// Configuration schema - extend baseStrategyConfigSchema for timeout
export const sshConfigSchema = baseStrategyConfigSchema.extend({
  host: z.string().describe("SSH server hostname"),
  port: z.number().int().min(1).max(65535).default(22),
  username: z.string().describe("SSH username"),
  password: configSecret({ id: "password" }).optional(),
  privateKey: configSecret({ id: "privateKey" }).optional(),
  // timeout inherited from baseStrategyConfigSchema (30s default)
});

type SshConfig = z.infer<typeof sshConfigSchema>;

// Transport client + the plugin's transport ref (collectors list the ref)
export type SshTransportClient = TransportClient<
  string,
  { exitCode: number; stdout: string; stderr: string }
>;
export const sshTransportPlugin = defineTransportPlugin<SshTransportClient>({
  pluginMetadata,
});

// Per-run result
const sshResultSchema = healthResultSchema({
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connected",
  }),
  connectionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Connection time",
    "x-chart-unit": "ms",
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
  }).optional(),
});

type SshResult = z.infer<typeof sshResultSchema>;

// Aggregated fields: chart metadata plus the incremental merge state
const sshAggregatedFields = {
  avgConnectionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": false,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": false,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-anomaly-enabled": false,
  }),
};
type SshAggregatedResult = InferAggregatedResult<typeof sshAggregatedFields>;

// Strategy implementation
export class SshHealthCheckStrategy extends HealthCheckStrategyBase<
  SshConfig,
  SshTransportClient,
  SshResult,
  typeof sshAggregatedFields
> {
  id = "ssh";
  label = "SSH";
  description = "Connect to a server over SSH and run a command";

  config = new Versioned({ version: 1, schema: sshConfigSchema });
  result = new Versioned({ version: 1, schema: sshResultSchema });
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: sshAggregatedFields,
  });
  transport = sshTransportPlugin;

  /**
   * Connect from the VALIDATED config. The base class's createClient has
   * already run this.config.validate() on the stored value.
   */
  protected async connect({
    config,
    signal,
  }: HealthCheckConnectParams<SshConfig>): Promise<
    ConnectedClient<SshTransportClient>
  > {
    const connection = await openSsh(config);
    signal?.addEventListener("abort", () => connection.end(), {
      once: true,
    });
    return {
      client: { exec: (command) => connection.exec(command) },
      close: async () => connection.end(),
    };
  }

  mergeResult({
    existing,
    run,
  }: HealthCheckMergeResultParams<
    SshAggregatedResult,
    SshResult
  >): SshAggregatedResult {
    const metadata = run.metadata;
    return {
      avgConnectionTime: mergeAverage({
        existing: existing?.avgConnectionTime,
        value: metadata?.connectionTimeMs,
      }),
      successRate: mergeRate({
        existing: existing?.successRate,
        success: metadata?.connected ?? false,
      }),
      errorCount: mergeCounter({
        existing: existing?.errorCount,
        increment: metadata?.error !== undefined,
      }),
    };
  }
}

interface SshConnection {
  exec(command: string): Promise<{ exitCode: number; stdout: string; stderr: string }>;
  end(): void;
}

function openSsh(config: SshConfig): Promise<SshConnection> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    client.on("ready", () => {
      resolve({
        exec(command) {
          return new Promise((execResolve, execReject) => {
            client.exec(command, (err, stream) => {
              if (err) return execReject(err);
              let stdout = "";
              let stderr = "";
              stream.on("data", (data: Buffer) => (stdout += data.toString()));
              stream.stderr.on("data", (data: Buffer) => (stderr += data.toString()));
              stream.on("close", (code: number | null) => {
                execResolve({ exitCode: code ?? 0, stdout: stdout.trim(), stderr: stderr.trim() });
              });
            });
          });
        },
        end() {
          client.end();
        },
      });
    });
    client.on("error", reject);
    client.connect({
      host: config.host,
      port: config.port,
      username: config.username,
      password: config.password,
      privateKey: config.privateKey,
      readyTimeout: config.timeout,
    });
  });
}
```

## Plugin Registration

Register strategies in your plugin's `init` phase:

```typescript
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { healthCheckStrategyExtensionPoint } from "@checkstack/healthcheck-backend-api";
import { SshHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        env
          .getExtensionPoint(healthCheckStrategyExtensionPoint)
          .register(new SshHealthCheckStrategy());
        logger.info("✅ SSH health check strategy registered");
      },
    });
  },
});
```

`register()` returns `{ dispose() }`; call `dispose()` to withdraw the contribution again (stored checks of that kind then report a missing strategy until it is registered anew). The health-check plugin (`core/healthcheck-backend`) owns both extension points and the registries behind them.

> [!IMPORTANT]
> Strategy IDs are automatically qualified with the owning plugin ID.
> A strategy with `id = "ssh"` registered by the `healthcheck-ssh` plugin becomes `healthcheck-ssh.ssh`.

To read the registered strategies from another plugin, depend on the service ref the health-check plugin provides (the registry resolves qualified ids only):

```ts
import { healthcheckServices } from "@checkstack/healthcheck-backend-api";

env.registerInit({
  deps: { healthCheckRegistry: healthcheckServices.healthCheckRegistry },
  init: async ({ healthCheckRegistry }) => {
    const ssh = healthCheckRegistry.getStrategy("healthcheck-ssh.ssh");
  },
});
```

### Running on satellites

A strategy plugin runs on a satellite agent when its `package.json` carries `"satellite": true` in the `checkstack` block. See [Satellite architecture](/checkstack/developer-guide/architecture/satellite/#how-the-agent-finds-plugins).

## Extending with Collectors

Strategies provide the transport layer. To add domain-specific metrics collection, create **collectors** that receive the connected transport client.

For example, the SSH strategy provides an `SshTransportClient`. Collectors like CPU, Memory, and Disk use this client to run shell commands and parse results.

See [Collector Plugin Development](/checkstack/developer-guide/backend/healthchecks/collectors/) for details on creating collectors.

## Testing

Use dependency injection to mock the underlying client library:

```typescript
import { describe, it, expect, mock } from "bun:test";
import { SshHealthCheckStrategy, type SshClient } from "./strategy";

describe("SshHealthCheckStrategy", () => {
  it("should create client and allow command execution", async () => {
    // Mock SSH client
    const mockSshClient: SshClient = {
      connect: mock().mockResolvedValue({
        exec: mock().mockResolvedValue({
          exitCode: 0,
          stdout: "hello",
          stderr: "",
        }),
        end: mock(),
      }),
    };

    const strategy = new SshHealthCheckStrategy(mockSshClient);
    const { client, close } = await strategy.createClient({
      config: {
        host: "test.example.com",
        port: 22,
        username: "testuser",
        password: "testpass",
        timeout: 10000,
      },
    });

    const result = await client.exec("echo hello");
    expect(result.stdout).toBe("hello");

    await close();
    expect(mockSshClient.connect).toHaveBeenCalled();
  });
});
```

## Next Steps

- [Collector Plugin Development](/checkstack/developer-guide/backend/healthchecks/collectors/) - Extend strategies with collectors
- [Versioned Configurations](/checkstack/developer-guide/backend/versioned-configs/) - Schema versioning and migrations
- [Plugin Development Guide](/checkstack/developer-guide/backend/plugins/) - General plugin patterns
