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

## The CreateClient Pattern

Strategies implement the `createClient()` method which:
1. Validates and narrows the configuration using `this.config.validate()`
2. Establishes a connection to the target service
3. Returns a `ConnectedClient<TClient>` with a close method

The platform executor handles:
- Calling `createClient()` and measuring connection latency
- Passing the transport client to registered collectors (in parallel)
- Ensuring `close()` is called in a `finally` block
- Enforcing a hard timeout around the entire execution (the timer is cleared as soon as the run settles)
- Aborting an optional `AbortSignal` when that hard timeout fires, and closing a client whose `createClient()` only resolves after the timeout

`createClient` receives that signal as an optional second argument. Honour it to tear down a socket, query, or session as soon as the run is abandoned; ignoring it is allowed, because the executor still calls `close()`:

```ts
async createClient(
  config: unknown,
  options?: HealthCheckClientOptions,
): Promise<ConnectedClient<MyTransportClient>> {
  const connection = await connect(this.config.validate(config));
  options?.signal?.addEventListener("abort", () => connection.destroy(), {
    once: true,
  });
  return { client: wrap(connection), close: () => connection.end() };
}
```

### Why `createClient` Receives `unknown`

The `createClient` method signature uses `unknown` instead of `TConfig` due to **TypeScript's contravariance rules** for function parameters. When strategies are stored in a heterogeneous registry, TypeScript cannot guarantee the caller will pass the correct specialized config type.

> [!NOTE]
> This is a compile-time constraint only. At runtime the executor migrates the
> stored (unversioned) config via `parseAssumingV1` - running the declared
> migration chain, then validating - before calling `createClient`, so the
> value always matches the strategy's current schema. See
> [Versioned data system](/checkstack/developer-guide/backend/versioned-configs/).

**How to implement it:**

```typescript
// In your strategy class:
async createClient(config: unknown): Promise<ConnectedClient<MyTransportClient>> {
  // Use this.config.validate() to narrow the type
  const validatedConfig = this.config.validate(config);
  // validatedConfig is now fully typed as your TConfig type
  
  const connection = await this.connect(validatedConfig);
  return {
    client: { exec: (cmd) => connection.execute(cmd) },
    close: () => connection.end(),
  };
}
```

You can also use your config input type directly in the method signature since TypeScript uses bivariant checking for methods:

```typescript
// This also works - TypeScript allows it due to method bivariance
async createClient(config: MyConfigInput): Promise<ConnectedClient<MyTransportClient>> {
  const validatedConfig = this.config.validate(config);
  // ...
}
```

### Interface Definition

```typescript
export interface HealthCheckStrategy<
  TConfig,
  TClient extends TransportClient<unknown, unknown>,
  TResult,
  TAggregatedResult
> {
  id: string;
  label: string;
  description?: string;
  /** Strategy category for UI grouping in the picker */
  category?: string;
  /**
   * Optional Markdown operator setup guide, rendered as a collapsible
   * "Setup guide" callout above the strategy config fields in the editor.
   * Use it for strategies that need host-side setup before the check can run
   * (e.g. a container runtime that requires a read-only socket-proxy). Keep it
   * concise and link to the full docs page.
   */
  setupInstructions?: string;

  /** Configuration schema with versioning */
  config: Versioned<TConfig>;

  /** Optional per-run result schema */
  result?: Versioned<TResult>;

  /** Aggregated result schema for bucket storage */
  aggregatedResult: Versioned<TAggregatedResult>;

  /** 
   * Create a connected transport client.
   * Use this.config.validate(config) to narrow the type.
   */
  createClient(
    config: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<ConnectedClient<TClient>>;

  /** Incrementally merge a new run into the aggregated result */
  mergeResult(
    existing: Record<string, unknown> | undefined,
    run: HealthCheckRunForAggregation<TResult>
  ): Record<string, unknown>;
}
```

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
  `connectMs` (and `tlsMs` where a handshake applies) in `createClient` and
  `processingMs` around the operation in `exec`.
- Request-per-`exec` strategies (HTTP, DNS, gRPC, Jenkins) initialise an empty
  `timings` object in `createClient` and mutate it from inside `exec`
  (last-request-wins). The HTTP probe derives the full DNS/connect/TLS/wait/
  transfer split from socket events.

```typescript
async createClient(config: unknown): Promise<ConnectedClient<TClient>> {
  const start = performance.now();
  const connection = await this.connect(/* ... */);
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
  return { client, timings, close: () => connection.end() };
}
```

A strategy with no meaningful sub-phases (ping, hardware, script) simply omits
`timings`; the run-detail UI then falls back to a coarse connection/processing
view from the legacy `connectionTimeMs`.

## Configuration Schema

Define connection parameters by extending `baseStrategyConfigSchema`. This provides the required `timeout` field with a sensible default (30 seconds). Use `configNumber` for numeric fields and `configSecret({ id })` for credential fields (both from `@checkstack/backend-api`):

```typescript
import { baseStrategyConfigSchema, configSecret, configNumber } from "@checkstack/backend-api";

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
> The `timeout` field is inherited from `baseStrategyConfigSchema` with a default of 30 seconds and a minimum of 100ms. You don't need to define it in your schema.

### Secret Fields

Fields declared with `configSecret({ id })` flow through the platform's one
config-secret extraction channel (see
[Secrets platform](/checkstack/developer-guide/backend/secrets/#config-secret-extraction-channel-configsecret));
the strategy code itself always receives the real value in `createClient` and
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
  HealthCheckStrategy,
  HealthCheckRunForAggregation,
  Versioned,
  z,
  configSecret,
  configNumber,
  mergeAverage,
  mergeRate,
  mergeCounter,
  averageStateSchema,
  rateStateSchema,
  counterStateSchema,
  type AverageState,
  type RateState,
  type CounterState,
  type ConnectedClient,
} from "@checkstack/backend-api";
import {
  healthResultBoolean,
  healthResultNumber,
  healthResultString,
  healthResultSchema,
} from "@checkstack/healthcheck-common";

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

// Transport client interface
interface SshTransportClient {
  exec(command: string): Promise<{ exitCode: number; stdout: string; stderr: string }>;
}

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

// Aggregated display schema (what's shown in charts)
const sshAggregatedDisplaySchema = healthResultSchema({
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

// Aggregated internal schema (state for incremental aggregation)
const sshAggregatedInternalSchema = z.object({
  _connectionTime: averageStateSchema,
  _successRate: rateStateSchema,
  _errorCount: counterStateSchema,
});

const sshAggregatedSchema = sshAggregatedDisplaySchema.merge(sshAggregatedInternalSchema);
type SshAggregatedResult = z.infer<typeof sshAggregatedSchema>;

// Strategy implementation
export class SshHealthCheckStrategy
  implements HealthCheckStrategy<SshConfig, SshTransportClient, SshResult, SshAggregatedResult>
{
  id = "ssh";
  label = "SSH health check";
  description = "SSH server connectivity";

  config = new Versioned({ version: 1, schema: sshConfigSchema });
  result = new Versioned({ version: 1, schema: sshResultSchema });
  aggregatedResult = new Versioned({ version: 1, schema: sshAggregatedSchema });

  /**
   * Create a connected SSH transport client.
   * The config parameter is 'unknown' at the interface level due to type erasure.
   * Use this.config.validate() to narrow it to your specific config type.
   */
  async createClient(config: unknown): Promise<ConnectedClient<SshTransportClient>> {
    // Validate and narrow the config type
    const validatedConfig = this.config.validate(config);

    // Connect to SSH server
    const connection = await this.connect(validatedConfig);

    return {
      client: {
        exec: (command: string) => connection.exec(command),
      },
      close: () => connection.end(),
    };
  }

  mergeResult(
    existing: SshAggregatedResult | undefined,
    run: HealthCheckRunForAggregation<SshResult>,
  ): SshAggregatedResult {
    const metadata = run.metadata;

    // Merge functions accept input without _type and return output with _type
    const connectionTime = mergeAverage(existing?._connectionTime, metadata?.connectionTimeMs);
    const successRate = mergeRate(existing?._successRate, metadata?.connected);
    const errorCount = mergeCounter(existing?._errorCount, !!metadata?.error);

    // State objects now include _type discriminator for reliable type detection
    // e.g., connectionTime = { _type: "average", _sum: 100, _count: 2, avg: 50 }
    return {
      _connectionTime: connectionTime,
      _successRate: successRate,
      _errorCount: errorCount,
      avgConnectionTime: connectionTime.avg,
      successRate: successRate.rate,
      errorCount: errorCount.count,
    };
  }

  private connect(config: SshConfig): Promise<SshConnection> {
    return new Promise((resolve, reject) => {
      const client = new Client();

      client.on("ready", () => {
        resolve({
          exec(command: string) {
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
}

interface SshConnection {
  exec(command: string): Promise<{ exitCode: number; stdout: string; stderr: string }>;
  end(): void;
}
```

## Plugin Registration

Register strategies in your plugin's `init` phase:

```typescript
import {
  createBackendPlugin,
  coreServices,
  healthCheckStrategyExtensionPoint,
} from "@checkstack/backend-api";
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

> [!IMPORTANT]
> Strategy IDs are automatically qualified with the owning plugin ID.
> A strategy with `id = "ssh"` registered by `healthcheck-ssh-backend` becomes `healthcheck-ssh-backend.ssh`.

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
      host: "test.example.com",
      port: 22,
      username: "testuser",
      password: "testpass",
      timeout: 10000,
    });

    const result = await client.exec("echo hello");
    expect(result.stdout).toBe("hello");

    close();
    expect(mockSshClient.connect).toHaveBeenCalled();
  });
});
```

## Next Steps

- [Collector Plugin Development](/checkstack/developer-guide/backend/healthchecks/collectors/) - Extend strategies with collectors
- [Versioned Configurations](/checkstack/developer-guide/backend/versioned-configs/) - Schema versioning and migrations
- [Plugin Development Guide](/checkstack/developer-guide/backend/plugins/) - General plugin patterns
