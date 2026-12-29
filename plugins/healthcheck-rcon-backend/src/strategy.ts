import { z } from "zod";
import RCON from "rcon-srcds";
import {
  MAX_HOSTNAME_CHARS,
  MAX_CREDENTIAL_CHARS,
} from "@checkstack/backend-api";
import {
  Versioned,
  configString,
  secret,
  configNumber,
} from "@checkstack/common";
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
  rconTransportPlugin,
  type RconTransportClient,
} from "@checkstack/healthcheck-rcon-common";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Configuration schema for RCON health checks.
 */
export const rconConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable connection field: supports `{{ environment.host }}` etc. so one
  // config covers N environments. Presence is enforced POST-RENDER in
  // `createClient`. `password` stays a secret (never templatable).
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "game.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(25_575)
    .describe("RCON port (25575 for Minecraft, 27015 for Source)"),
  password: secret({ id: "password" })
    .max(MAX_CREDENTIAL_CHARS)
    .describe("The remote console password from the server's settings."),
  ...allowedHostsConfig,
});

export type RconConfig = z.infer<typeof rconConfigSchema>;

/**
 * Post-render validator for the required `host`. The stored value is a plain
 * templatable string, so presence cannot be checked at store time; the executor
 * renders `{{ environment.* }}` per environment, then this rejects a render that
 * collapsed to empty/whitespace. An empty host is a config error that prevents
 * the probe - transport-failure semantics.
 */
const renderedRequiredSchema = z.string().trim().min(1);

/**
 * Per-run result metadata.
 */
const rconResultSchema = healthResultSchema({
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connected",
    "x-chart-true-label": "connected",
    "x-chart-false-label": "disconnected",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-priority": 20,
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

type RconResult = z.infer<typeof rconResultSchema>;

/** Aggregated field definitions for bucket merging */
const rconAggregatedFields = {
  avgConnectionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Latency: wider band, debounce, and practical floors.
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
    // The per-bucket maximum is dominated by single slow outliers and is far
    // noisier than the average twin, which we keep enabled. Disable to avoid
    // alert fatigue from one-off connection spikes.
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    // Availability percent: a sustained drop is a real problem.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    // Raw per-bucket error counts vary with traffic and bucket boundaries and
    // have no stable baseline. Success rate already covers failures as a
    // normalized percent, so disable this absolute twin.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
};

type RconAggregatedResult = InferAggregatedResult<typeof rconAggregatedFields>;

// ============================================================================
// RCON CLIENT INTERFACE (for testability)
// ============================================================================

export interface RconConnection {
  command(cmd: string): Promise<string>;
  disconnect(): void;
}

export interface RconClient {
  connect(config: {
    host: string;
    port: number;
    password: string;
    timeout: number;
  }): Promise<RconConnection>;
}

// Default client using rcon-srcds
const defaultRconClient: RconClient = {
  async connect(config) {
    const rcon = new RCON({
      host: config.host,
      port: config.port,
      timeout: config.timeout,
    });

    await rcon.authenticate(config.password);

    return {
      async command(cmd: string): Promise<string> {
        const result = await rcon.execute(cmd);
        // rcon.execute can return boolean for some commands, coerce to string
        return typeof result === "string" ? result : String(result);
      },
      disconnect() {
        rcon.disconnect();
      },
    };
  },
};

/**
 * `rcon-srcds` has no per-command timeout, so a silent server would stall
 * `exec` until the executor's hard timeout. Reject after `timeoutMs` (the
 * strategy's `timeout` config) and close the socket. A timeout is a transport
 * failure (healthcheck-collectors rule).
 */
export async function withCommandTimeout<T>({
  promise,
  timeoutMs,
  onTimeout,
}: {
  promise: Promise<T>;
  timeoutMs: number;
  onTimeout: () => void;
}): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout();
      } catch {
        // socket already closed
      }
      reject(new Error(`RCON command timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  // The command promise may reject later (socket closed); don't leave it unhandled.
  promise.catch(() => {});
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// STRATEGY
// ============================================================================

export class RconHealthCheckStrategy extends HealthCheckStrategyBase<
  RconConfig,
  RconTransportClient,
  RconResult,
  typeof rconAggregatedFields
> {
  id = "rcon";
  transport = rconTransportPlugin;
  label = "Game server (RCON)";
  description =
    "Connect to a game server over RCON (Minecraft, CS:GO and others) and run commands";
  category = StrategyCategory.GAMING;
  connectionIsTheCheck = true;
  example = "a command to run";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "rcon",
      label: "Game server (RCON)",
      description: "Send an RCON command to a game server.",
      icon: "Gamepad2",
      collectors: [{ collectorId: "healthcheck-rcon.command" }],
    },
  ];

  private rconClient: RconClient;

  constructor(rconClient: RconClient = defaultRconClient) {
    super();
    this.rconClient = rconClient;
  }

  config: Versioned<RconConfig> = new Versioned({
    version: 1,
    schema: rconConfigSchema,
  });

  result: Versioned<RconResult> = new Versioned({
    version: 1,
    schema: rconResultSchema,
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: rconAggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: RconAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<RconResult>;
  }): RconAggregatedResult {
    const metadata = run.metadata;

    const avgConnectionTime = mergeAverage({
      existing: existing?.avgConnectionTime,
      value: metadata?.connectionTimeMs,
    });

    const maxConnectionTime = mergeMinMax({
      existing: existing?.maxConnectionTime,
      value: metadata?.connectionTimeMs,
    });

    const isSuccess = metadata?.connected ?? false;
    const successRate = mergeRate({
      existing: existing?.successRate,
      success: isSuccess,
    });

    const hasError = metadata?.error !== undefined;
    const errorCount = mergeCounter({
      existing: existing?.errorCount,
      increment: hasError,
    });

    return { avgConnectionTime, maxConnectionTime, successRate, errorCount };
  }

  /**
   * Create a connected RCON transport client.
   */
  protected async connect({
    config: validatedConfig,
  }: {
    config: RconConfig;
  }): Promise<ConnectedClient<RconTransportClient>> {
    // Post-render guard: `host` is a templatable string, so its presence cannot
    // be checked at store time. The executor has already rendered
    // `{{ environment.* }}`; reject a render that collapsed to empty so the run
    // fails clearly instead of attempting an empty connection.
    const host = renderedRequiredSchema.safeParse(validatedConfig.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(validatedConfig.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }

    const connectStart = performance.now();
    const connection = await this.rconClient.connect({
      host: host.data,
      port: validatedConfig.port,
      password: validatedConfig.password,
      timeout: validatedConfig.timeout,
    });
    // connect() establishes the socket and authenticates in one step.
    const timings: TransportTimings = {
      connectMs: Math.max(0, Math.round(performance.now() - connectStart)),
    };

    return {
      client: {
        exec: async (command: string) => {
          const cmdStart = performance.now();
          const response = await withCommandTimeout({
            promise: connection.command(command),
            timeoutMs: validatedConfig.timeout,
            onTimeout: () => connection.disconnect(),
          });
          // Same timings reference returned below; last command wins.
          timings.processingMs = Math.max(
            0,
            Math.round(performance.now() - cmdStart),
          );
          return { response };
        },
      },
      timings,
      close: async () => connection.disconnect(),
    };
  }
}
