import { tlsServerName, withGuardedAddress } from "@checkstack/net-probe-utils";
import { z } from "zod";
import { guardClient } from "./driver-guard";
import { Client, type ClientConfig, type QueryResult } from "pg";
import {
  MAX_HOSTNAME_CHARS,
  MAX_IDENTIFIER_CHARS,
  MAX_CREDENTIAL_CHARS,
  MAX_PEM_CHARS,
  resolveOutboundCaIf,
  withTrustCheckstackCertificates,
} from "@checkstack/backend-api";
import {
  HealthCheckStrategyBase,
  HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  aggregatedRate,
  aggregatedCounter,
  mergeAverage,
  mergeRate,
  mergeCounter,
  mergeMinMax,
  type ConnectedClient,
  type TransportTimings,
  type InferAggregatedResult,
  allowedHostsConfig,
  baseStrategyConfigSchema,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultNumber,
  healthResultString,
  healthResultSchema,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import {
  postgresTransportPlugin,
  type PostgresTransportClient,
  type SqlQueryRequest,
  type SqlQueryResult,
} from "./transport-client";
import {
  extractErrorMessage,
  Versioned,
  configString,
  secret,
  configNumber,
  configBoolean,
  migrationChain,
} from "@checkstack/common";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Configuration schema for PostgreSQL health checks.
 */
export const postgresConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable connection fields: support `{{ environment.host }}` etc. so one
  // config covers N environments. Presence is enforced POST-RENDER in
  // `createClient`. `password` stays a secret (never templatable).
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "db.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(5432)
    .describe("Usually 5432."),
  database: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .describe(
      "Database name.",
    ),
  user: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .describe(
      "The user the check signs in as. Reading rights are enough.",
    ),
  password: secret({ id: "password" })
    .max(MAX_CREDENTIAL_CHARS)
    .describe("The password of this user."),
  ssl: configBoolean({}).default(false).describe("Use SSL connection")
    .meta({ title: "Use SSL/TLS" }),
  sslRejectUnauthorized: configBoolean({})
    .default(false)
    .describe(
      "Verify the server's TLS certificate (only applies when SSL is enabled). Off by default for backwards compatibility; turn it on to reject self-signed / untrusted certificates.",
    )
    .meta({ title: "Verify the server certificate" }),
  sslCa: configString({ "x-editor-types": ["raw"] })
    .max(MAX_PEM_CHARS)
    .optional()
    .describe(
      "PEM-encoded CA certificate(s) used to verify the server certificate when SSL verification is enabled (e.g. a private CA).",
    )
    .meta({ title: "CA certificate" }),
  trustCheckstackCertificates: configBoolean({})
    .default(true)
    .describe(
      "Also trust the certificates added under Settings > Outbound network > Trusted certificates (only applies when SSL is enabled). The system root certificates stay trusted.",
    )
    .meta({ title: "Trust Checkstack's certificates" }),
  ...allowedHostsConfig,
});

export type PostgresConfig = z.infer<typeof postgresConfigSchema>;

/**
 * Post-render validator for required connection fields. The stored values are
 * plain templatable strings, so presence cannot be checked at store time; the
 * executor renders `{{ environment.* }}` per environment, then this rejects a
 * render that collapsed to empty/whitespace. An empty host/database/user is a
 * config error that prevents the probe - transport-failure semantics.
 */
const renderedRequiredSchema = z.string().trim().min(1);

/**
 * Per-run result metadata.
 */
const postgresResultSchema = healthResultSchema({
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connected",
    "x-chart-true-label": "connected",
    "x-chart-false-label": "disconnected",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-good-direction": "up",
  }),
  connectionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type PostgresResult = z.infer<typeof postgresResultSchema>;

/** Aggregated field definitions for bucket merging */
const postgresAggregatedFields = {
  avgConnectionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Connection latency saturation. Err wider and require sustained drift plus
    // a practical floor so a fast handshake is not flagged on small jitter.
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  maxConnectionTime: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max connection time",
    "x-chart-unit": "ms",
    // The per-bucket maximum is inherently spiky: one slow handshake (GC pause,
    // transient network blip) moves it sharply, so baselining it produces noisy
    // alerts. Average connection time already covers the latency-saturation
    // signal, so the max is off by default and remains chartable.
    "x-anomaly-enabled": false,
    "x-chart-good-direction": "down",
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    // Availability percent. Require a few consecutive degraded buckets and a
    // meaningful absolute drop so a single transient failure does not alert.
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    // Raw error count per bucket scales with check frequency and bucket size,
    // so it has no stable universal baseline. Success rate already expresses
    // failures as a normalized percent, so this absolute twin is off by default
    // to avoid duplicate, volume-sensitive alerts.
    "x-anomaly-enabled": false,
    "x-chart-good-direction": "down",
    "x-chart-priority": 90,
  }),
};

type PostgresAggregatedResult = InferAggregatedResult<
  typeof postgresAggregatedFields
>;

/**
 * Map the SSL config fields to `pg`'s `ssl` option. SSL off => `undefined`
 * (plain connection). SSL on => verification is controlled by
 * `sslRejectUnauthorized` (default false, the historical behavior) with an
 * optional custom CA bundle.
 */
export function buildPostgresSslOptions({
  ssl,
  sslRejectUnauthorized,
  sslCa,
  trustedCa,
}: {
  ssl: boolean;
  sslRejectUnauthorized?: boolean;
  sslCa?: string;
  /**
   * The platform's trusted CA list (system roots plus the Trusted
   * certificates), already resolved for THIS connection; merged with `sslCa`.
   */
  trustedCa?: readonly string[];
}): ClientConfig["ssl"] {
  if (!ssl) return undefined;
  const custom = sslCa?.trim();
  // Trusted certificates already include the system roots; a custom CA is
  // added on top. Without trusted extras the custom CA alone is used (as before).
  const ca =
    trustedCa === undefined
      ? custom
      : custom
        ? [...trustedCa, custom]
        : [...trustedCa];
  return {
    rejectUnauthorized: sslRejectUnauthorized ?? false,
    ...(ca ? { ca } : {}),
  };
}

// ============================================================================
// DATABASE CLIENT INTERFACE (for testability)
// ============================================================================

interface DbQueryResult {
  rowCount: number | null;
  rows?: unknown[];
}

export interface DbClient {
  connect(config: ClientConfig): Promise<{
    query(sql: string): Promise<DbQueryResult>;
    end(): Promise<void>;
  }>;
}

/**
 * Connect to the checked address of the configured host, keeping the name for
 * TLS verification. A path is a unix socket and is passed on as it is.
 */
async function connectPinned(config: ClientConfig): Promise<Client> {
  const host = config.host ?? "localhost";
  const open = async (target: ClientConfig) => {
    const client = new Client(target);
    guardClient({ client });
    try {
      await client.connect();
    } catch (error) {
      // A failed / timed-out connect must not leave the socket open.
      client.end().catch(() => {});
      throw error;
    }
    return client;
  };
  if (host.startsWith("/")) return open(config);
  return withGuardedAddress({
    host,
    attempt: ({ ip }) => {
      const servername = tlsServerName(host);
      const ssl =
        typeof config.ssl === "object" && servername !== undefined
          ? { ...config.ssl, servername }
          : config.ssl;
      return open({ ...config, host: ip, ssl });
    },
  });
}

// Default client using pg
/**
 * A query with several statements answers with one result per statement. The
 * last one that returns rows is the query's answer; with none, the last one.
 */
export function answerOf(
  result: QueryResult | QueryResult[],
): DbQueryResult {
  const results = Array.isArray(result) ? result : [result];
  const answer =
    results.findLast((entry) => entry.fields.length > 0) ?? results.at(-1);
  return { rowCount: answer?.rowCount ?? null, rows: answer?.rows ?? [] };
}

const defaultDbClient: DbClient = {
  async connect(config) {
    const client = await connectPinned(config);
    return {
      async query(sql: string): Promise<DbQueryResult> {
        return answerOf(await client.query(sql));
      },
      async end() {
        await client.end();
      },
    };
  },
};

function refusesStatementTimeout({ error }: { error: unknown }): boolean {
  return /unsupported startup parameter.*statement_timeout/i.test(
    extractErrorMessage(error),
  );
}

// ============================================================================
// STRATEGY
// ============================================================================

export class PostgresHealthCheckStrategy extends HealthCheckStrategyBase<
  PostgresConfig,
  PostgresTransportClient,
  PostgresResult,
  typeof postgresAggregatedFields
> {
  id = "postgres";
  transport = postgresTransportPlugin;
  label = "PostgreSQL";
  description = "Connect to a PostgreSQL database and run a query";
  category = StrategyCategory.DATABASE;
  connectionIsTheCheck = true;
  example = "a query to run";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "database",
      label: "PostgreSQL database",
      description: "Connect to PostgreSQL and run a query.",
      icon: "Database",
      featuredOrder: 5,
      collectors: [{ collectorId: "healthcheck-postgres.query" }],
    },
  ];

  private dbClient: DbClient;

  constructor(dbClient: DbClient = defaultDbClient) {
    super();
    this.dbClient = dbClient;
  }

  config: Versioned<PostgresConfig> = new Versioned({
    version: 3,
    schema: postgresConfigSchema,
    migrations: migrationChain<z.input<typeof postgresConfigSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no config changes)",
        migrate: (data) => data,
      })
      .step({
        fromVersion: 2,
        toVersion: 3,
        description: "Add trustCheckstackCertificates (enabled for existing checks)",
        // IDEMPOTENT: an explicit choice is kept; only a missing field is set.
        migrate: (data) => withTrustCheckstackCertificates(data),
      }),
  });

  result: Versioned<PostgresResult> = new Versioned({
    version: 2,
    schema: postgresResultSchema,
    migrations: migrationChain<z.input<typeof postgresResultSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no result changes)",
        migrate: (data) => data,
      }),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: postgresAggregatedFields,
  });

  mergeResult(
    { existing, run }: { existing: PostgresAggregatedResult | undefined; run: HealthCheckRunForAggregation<PostgresResult> },
  ): PostgresAggregatedResult {
    const metadata = run.metadata;

    const avgConnectionTime = mergeAverage(
      { existing: existing?.avgConnectionTime, value: metadata?.connectionTimeMs },
    );

    const maxConnectionTime = mergeMinMax(
      { existing: existing?.maxConnectionTime, value: metadata?.connectionTimeMs },
    );

    const isSuccess = metadata?.connected ?? false;
    const successRate = mergeRate({ existing: existing?.successRate, success: isSuccess });

    const hasError = metadata?.error !== undefined;
    const errorCount = mergeCounter({ existing: existing?.errorCount, increment: hasError });

    return { avgConnectionTime, maxConnectionTime, successRate, errorCount };
  }

  protected async connect(
    { config: validatedConfig, signal }: { config: PostgresConfig; signal?: AbortSignal },
  ): Promise<ConnectedClient<PostgresTransportClient>> {
    // Post-render guard: the connection fields are templatable strings, so their
    // presence cannot be checked at store time. The executor has already
    // rendered `{{ environment.* }}`; reject a render that collapsed to empty so
    // the run fails clearly instead of attempting an empty connection.
    const rendered = z
      .object({
        host: renderedRequiredSchema,
        database: renderedRequiredSchema,
        user: renderedRequiredSchema,
      })
      .safeParse({
        host: validatedConfig.host,
        database: validatedConfig.database,
        user: validatedConfig.user,
      });
    if (!rendered.success) {
      throw new Error(
        `Rendered PostgreSQL connection fields are empty ` +
          `(host/database/user). Check the {{ environment.* }} templating ` +
          `for this environment.`,
      );
    }

    const options: ClientConfig = {
      host: rendered.data.host,
      port: validatedConfig.port,
      database: rendered.data.database,
      user: rendered.data.user,
      password: validatedConfig.password,
      ssl: buildPostgresSslOptions({
        ssl: validatedConfig.ssl,
        sslRejectUnauthorized: validatedConfig.sslRejectUnauthorized,
        sslCa: validatedConfig.sslCa,
        // Read per connection (never cached) so a certificate added in the UI
        // applies without a restart. Only needed when SSL is on.
        trustedCa:
          validatedConfig.ssl
            ? await resolveOutboundCaIf({
                trust: validatedConfig.trustCheckstackCertificates,
              })
            : undefined,
      }),
      connectionTimeoutMillis: validatedConfig.timeout,
      // Bound each query by the check timeout both client-side (pg stops
      // waiting) and server-side (the backend cancels the statement, below), so
      // a slow query can never outlive the run.
      query_timeout: validatedConfig.timeout,
    };
    let connectStart = performance.now();
    const connection = await this.dbClient
      .connect({ ...options, statement_timeout: validatedConfig.timeout })
      .catch((error: unknown) => {
        // A connection pooler such as PgBouncer refuses startup parameters it
        // does not track. A `SET` after connecting is no way around it: the
        // pooler shares the server session with other clients, who would
        // inherit the limit. The client-side bound still applies.
        if (!refusesStatementTimeout({ error })) throw error;
        connectStart = performance.now();
        return this.dbClient.connect(options);
      });

    // The executor aborts the signal when the run's hard timeout fires: close
    // the connection so the backend session is released immediately.
    let closed = false;
    const closeConnection = () => {
      if (closed) return;
      closed = true;
      signal?.removeEventListener("abort", closeConnection);
      connection.end().catch(() => {
        // Ignore close errors
      });
    };
    if (signal?.aborted) {
      closeConnection();
      throw new Error("PostgreSQL connection aborted (run timed out)");
    }
    signal?.addEventListener("abort", closeConnection, {
      once: true,
    });
    const timings: TransportTimings = {
      connectMs: Math.max(0, Math.round(performance.now() - connectStart)),
    };

    const client: PostgresTransportClient = {
      async exec(request: SqlQueryRequest): Promise<SqlQueryResult> {
        try {
          const queryStart = performance.now();
          const result = await connection.query(request.query);
          timings.processingMs = Math.max(
            0,
            Math.round(performance.now() - queryStart),
          );
          return {
            rowCount: result.rowCount ?? 0,
            ...(result.rows ? { rows: result.rows } : {}),
          };
        } catch (error) {
          return {
            rowCount: 0,
            error: extractErrorMessage(error),
          };
        }
      },
    };

    return {
      client,
      timings,
      close: async () => closeConnection(),
    };
  }
}
