import { withGuardedAddress } from "@checkstack/net-probe-utils";
import net from "node:net";
import { z } from "zod";
import mysql from "mysql2";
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
  mysqlTransportPlugin,
  type MysqlTransportClient,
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
 * Configuration schema for MySQL health checks.
 */
export const mysqlConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable connection fields: support `{{ environment.host }}` etc. so one
  // config covers N environments. Presence is enforced POST-RENDER in
  // `createClient`. `password` stays a secret (never templatable - see
  // assertNoSecretTemplatableConflict).
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "db.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(3306)
    .describe("Usually 3306."),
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
  ssl: configBoolean({}).default(false).describe("Use SSL/TLS connection")
    .meta({ title: "Use SSL/TLS" }),
  sslRejectUnauthorized: configBoolean({})
    .default(false)
    .describe(
      "Verify the server's TLS certificate (only applies when SSL is enabled). Off by default; turn it on to reject self-signed / untrusted certificates.",
    )
    .meta({ title: "Verify the server certificate" }),
  allowPublicKeyRetrieval: configBoolean({})
    .default(true)
    .describe(
      "Only applies when SSL is off. MySQL 8 then sends the key that protects the password over the open connection, so someone in the same network could read the password. Turn this off if your database only accepts SSL.",
    )
    .meta({ title: "Allow password sign-in without SSL" }),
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

export type MysqlConfig = z.infer<typeof mysqlConfigSchema>;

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
const mysqlResultSchema = healthResultSchema({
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
    // Err wider so small jitter on a fast connection does not alert.
    "x-anomaly-sensitivity": 2.5,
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

type MysqlResult = z.infer<typeof mysqlResultSchema>;

/** Aggregated field definitions for bucket merging */
const mysqlAggregatedFields = {
  avgConnectionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  maxConnectionTime: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max connection time",
    "x-chart-unit": "ms",
    // Max within a bucket is dominated by single transient spikes, so a learned
    // baseline over it is highly noisy. Avg connection time already covers the
    // latency signal, so this is off by default and remains chartable.
    "x-anomaly-enabled": false,
    "x-chart-good-direction": "down",
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    // Ignore sub-5% wobble in the success rate so brief blips do not alert.
    "x-anomaly-min-absolute-delta": 5,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    // Raw error count scales with how many checks landed in the bucket, so its
    // baseline drifts with cadence rather than health. Success rate (percent)
    // is the stable twin for this signal, so the absolute count is off by
    // default and remains chartable.
    "x-anomaly-enabled": false,
    "x-chart-good-direction": "down",
    "x-chart-priority": 90,
  }),
};

type MysqlAggregatedResult = InferAggregatedResult<
  typeof mysqlAggregatedFields
>;

// ============================================================================
// DATABASE CLIENT INTERFACE (for testability)
// ============================================================================

interface DbQueryResult {
  rowCount: number;
  rows?: unknown[];
}

/** TLS options handed to the MySQL driver when SSL is enabled. */
export interface MysqlSslOptions {
  rejectUnauthorized: boolean;
  ca?: string | string[];
}

/**
 * Map the SSL config fields to the driver's `ssl` option. SSL off (the
 * default, i.e. every config stored before this option existed) =>
 * `undefined`, a plain connection exactly as before.
 */
export function buildMysqlSslOptions({
  ssl,
  sslRejectUnauthorized,
  sslCa,
  trustedCa,
}: {
  ssl?: boolean;
  sslRejectUnauthorized?: boolean;
  sslCa?: string;
  /**
   * The platform's trusted CA list (system roots plus the Trusted
   * certificates), already resolved for THIS connection; merged with `sslCa`.
   */
  trustedCa?: readonly string[];
}): MysqlSslOptions | undefined {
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

interface DbConnection {
  query(sql: string): Promise<DbQueryResult>;
  end(): Promise<void>;
  /** Drop the connection at once, also while a statement is still running. */
  destroy(): void;
}

export interface DbClient {
  connect(config: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    connectTimeout: number;
    /** Per-query timeout (ms); the query is aborted when it elapses. */
    queryTimeout?: number;
    ssl?: MysqlSslOptions;
    /** Accept the server's password key over a connection without SSL. */
    allowPublicKeyRetrieval: boolean;
  }): Promise<DbConnection>;
}

// Default client using mysql2
const defaultDbClient: DbClient = {
  connect(config) {
    return withGuardedAddress({
      host: config.host,
      attempt: ({ ip }) => connectMysql({ config, ip }),
    });
  },
};

/** One connection over a socket to the already checked address `ip`. */
async function connectMysql({
  config,
  ip,
}: {
  config: Parameters<DbClient["connect"]>[0];
  ip: string;
}): Promise<DbConnection> {
    // The driver can only close politely, behind the running statement, so the
    // socket is ours: destroying it is what frees the server session.
    const socket = net.connect({ host: ip, port: config.port });
    socket.setNoDelay(true);
    const connection = mysql.createConnection({
      // Not dialed (the socket is ours): the name TLS verifies.
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      connectTimeout: config.connectTimeout,
      allowPublicKeyRetrieval: config.allowPublicKeyRetrieval,
      ...(config.ssl ? { ssl: config.ssl } : {}),
      stream: () => socket,
    });
    // Kept for the connection's lifetime: the driver also emits a lost
    // connection as an event, which must not go unhandled.
    connection.on("error", () => {});
    try {
      await new Promise<void>((resolve, reject) => {
        connection.connect((error) => (error ? reject(error) : resolve()));
      });
    } catch (error) {
      socket.destroy();
      throw error;
    }
    const db = connection.promise();
    // The driver does not settle every statement of a connection that broke.
    const lost = new Promise<never>((_, reject) => {
      socket.once("close", () =>
        // After the driver had its say: its error names the cause.
        setImmediate(() => reject(new Error("The connection to the MySQL server was lost"))),
      );
    });
    lost.catch(() => {});

    return {
      async query(sql: string): Promise<DbQueryResult> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timedOut = new Promise<never>((_, reject) => {
          if (config.queryTimeout === undefined) return;
          timer = setTimeout(() => {
            reject(new Error(`Query timeout after ${config.queryTimeout}ms`));
            // The statement still runs: closing the connection releases it
            // instead of blocking everything behind it.
            socket.destroy();
          }, config.queryTimeout);
        });
        try {
          const [rows] = await Promise.race([db.execute(sql), lost, timedOut]);
          return Array.isArray(rows)
            ? { rowCount: rows.length, rows }
            : { rowCount: 0 };
        } finally {
          clearTimeout(timer);
        }
      },
      async end() {
        if (!socket.destroyed) await db.end();
      },
      destroy() {
        socket.destroy();
      },
    };
}

// ============================================================================
// STRATEGY
// ============================================================================

export class MysqlHealthCheckStrategy extends HealthCheckStrategyBase<
  MysqlConfig,
  MysqlTransportClient,
  MysqlResult,
  typeof mysqlAggregatedFields
> {
  id = "mysql";
  transport = mysqlTransportPlugin;
  label = "MySQL";
  description = "Connect to a MySQL database and run a query";
  category = StrategyCategory.DATABASE;
  connectionIsTheCheck = true;
  example = "a query to run";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "mysql",
      label: "MySQL database",
      description: "Connect to MySQL and run a query.",
      icon: "Database",
      collectors: [{ collectorId: "healthcheck-mysql.query" }],
    },
  ];

  private dbClient: DbClient;

  constructor(dbClient: DbClient = defaultDbClient) {
    super();
    this.dbClient = dbClient;
  }

  config: Versioned<MysqlConfig> = new Versioned({
    version: 3,
    schema: mysqlConfigSchema,
    migrations: migrationChain<z.input<typeof mysqlConfigSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no config changes)",
        migrate: (data) => data,
      })
      .step({
        fromVersion: 2,
        toVersion: 3,
        description:
          "Add trustCheckstackCertificates (enabled for existing checks)",
        // IDEMPOTENT: an explicit choice is kept; only a missing field is set.
        migrate: (data) => withTrustCheckstackCertificates(data),
      }),
  });

  result: Versioned<MysqlResult> = new Versioned({
    version: 2,
    schema: mysqlResultSchema,
    migrations: migrationChain<z.input<typeof mysqlResultSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no result changes)",
        migrate: (data) => data,
      }),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: mysqlAggregatedFields,
  });

  mergeResult(
    { existing, run }: { existing: MysqlAggregatedResult | undefined; run: HealthCheckRunForAggregation<MysqlResult> },
  ): MysqlAggregatedResult {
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
    { config: validatedConfig, signal }: { config: MysqlConfig; signal?: AbortSignal },
  ): Promise<ConnectedClient<MysqlTransportClient>> {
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
        `Rendered MySQL connection fields are empty ` +
          `(host/database/user). Check the {{ environment.* }} templating ` +
          `for this environment.`,
      );
    }

    const ssl = buildMysqlSslOptions({
      ssl: validatedConfig.ssl,
      sslRejectUnauthorized: validatedConfig.sslRejectUnauthorized,
      sslCa: validatedConfig.sslCa,
      // Read per connection (never cached) so a certificate added in the UI
      // applies without a restart. Only needed when SSL is on.
      trustedCa: validatedConfig.ssl
        ? await resolveOutboundCaIf({
            trust: validatedConfig.trustCheckstackCertificates,
          })
        : undefined,
    });
    const connectStart = performance.now();
    const connection = await this.dbClient.connect({
      host: rendered.data.host,
      port: validatedConfig.port,
      database: rendered.data.database,
      user: rendered.data.user,
      password: validatedConfig.password,
      connectTimeout: validatedConfig.timeout,
      // Bound each query by the check timeout so a slow query cannot outlive
      // the run.
      queryTimeout: validatedConfig.timeout,
      allowPublicKeyRetrieval: validatedConfig.allowPublicKeyRetrieval,
      ...(ssl ? { ssl } : {}),
    });

    // The executor aborts the signal when the run's hard timeout fires: drop
    // the connection so the server session is released immediately. A polite
    // end() would wait behind the statement that is still running.
    let closed = false;
    const abortConnection = () => {
      closed = true;
      connection.destroy();
    };
    const closeConnection = () => {
      if (closed) return;
      closed = true;
      signal?.removeEventListener("abort", abortConnection);
      connection.end().catch(() => {
        // Ignore close errors
      });
    };
    if (signal?.aborted) {
      abortConnection();
      throw new Error("MySQL connection aborted (run timed out)");
    }
    signal?.addEventListener("abort", abortConnection, {
      once: true,
    });
    const timings: TransportTimings = {
      connectMs: Math.max(0, Math.round(performance.now() - connectStart)),
    };

    const client: MysqlTransportClient = {
      async exec(request: SqlQueryRequest): Promise<SqlQueryResult> {
        try {
          const queryStart = performance.now();
          const result = await connection.query(request.query);
          timings.processingMs = Math.max(
            0,
            Math.round(performance.now() - queryStart),
          );
          return {
            rowCount: result.rowCount,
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
