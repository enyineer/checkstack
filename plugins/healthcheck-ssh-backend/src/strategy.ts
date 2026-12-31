import { z } from "zod";
import {
  MAX_HOSTNAME_CHARS,
  MAX_IDENTIFIER_CHARS,
  MAX_CREDENTIAL_CHARS,
  MAX_PEM_CHARS,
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
import type { SshTransportClient, SshCommandResult } from "./transport-client";
import { createSsh2Client, type SshClient } from "./ssh2-client";
import { parseHostKeyFingerprint } from "./host-key";
import { sshTransportPlugin } from "@checkstack/healthcheck-ssh-common";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Configuration schema for SSH health checks.
 */
export const sshConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable connection fields: support `{{ environment.host }}` etc. so one
  // config covers N environments. Presence is enforced POST-RENDER in
  // `createClient`. The auth secrets stay `secret()` (never templatable).
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "server.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true }).int().min(1).max(65_535).default(22).describe("Usually 22."),
  username: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .describe(
      "The user the check signs in as.",
    ),
  password: secret({ id: "password" })
    .max(MAX_CREDENTIAL_CHARS)
    .describe("Password for authentication")
    .optional(),
  privateKey: secret({ id: "privateKey" })
    .max(MAX_PEM_CHARS)
    .describe("Private key for authentication")
    .optional(),
  passphrase: secret({ id: "passphrase" })
    .max(MAX_CREDENTIAL_CHARS)
    .describe("Passphrase for private key")
    .optional(),
  hostKeyFingerprint: configString({})
    .max(MAX_IDENTIFIER_CHARS)
    .optional()
    .describe(
      "Pinned server host key fingerprint, e.g. SHA256:... as printed by ssh-keygen -lf (MD5 hex is also accepted). When set, the connection fails if the server presents a different host key. Leave empty to accept any host key.",
    )
    .meta({ title: "Host key fingerprint" }),
  ...allowedHostsConfig,
});

export type SshConfig = z.infer<typeof sshConfigSchema>;

/**
 * Post-render validator for required connection fields. The stored values are
 * plain templatable strings, so presence cannot be checked at store time; the
 * executor renders `{{ environment.* }}` per environment, then this rejects a
 * render that collapsed to empty/whitespace. An empty host/username is a config
 * error that prevents the probe - transport-failure semantics.
 */
const renderedRequiredSchema = z.string().trim().min(1);

/**
 * Per-run result metadata.
 */
const sshResultSchema = healthResultSchema({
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

type SshResult = z.infer<typeof sshResultSchema>;

/** Aggregated field definitions for bucket merging */
const sshAggregatedFields = {
  avgConnectionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    // Latency: err wider and require a sustained, practically-significant
    // slowdown so small jitter never alerts.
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
    // A per-bucket max is the most outlier-sensitive aggregate: a single slow
    // run drives it, so baselining it produces noisy alerts. The average twin
    // already covers sustained latency regressions, so keep this off by default
    // (still chartable for tail-latency inspection).
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    // Availability percent: confirm a sustained drop and require a few percent
    // of real movement before alerting.
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    // Disabled by default: an absolute error count per bucket scales with the
    // number of samples in the bucket, so its baseline drifts with traffic
    // volume rather than with a real problem. Availability is already covered
    // by successRate (the percent form), so prefer that and keep this off.
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
};

type SshAggregatedResult = InferAggregatedResult<typeof sshAggregatedFields>;

// ============================================================================
// SSH CLIENT INTERFACE (for testability)
// ============================================================================

export type { SshClient, SshConnection } from "./ssh2-client";

const defaultSshClient: SshClient = createSsh2Client();

// ============================================================================
// STRATEGY
// ============================================================================

export class SshHealthCheckStrategy extends HealthCheckStrategyBase<
  SshConfig,
  SshTransportClient,
  SshResult,
  typeof sshAggregatedFields
> {
  id = "ssh";
  transport = sshTransportPlugin;
  label = "SSH";
  description = "Connect to a server over SSH and run a command";
  category = StrategyCategory.INFRASTRUCTURE;
  connectionIsTheCheck = true;
  example = "a command to run";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "ssh",
      label: "SSH command",
      description: "Run a command over SSH and check its exit code and output.",
      icon: "SquareTerminal",
      collectors: [{ collectorId: "healthcheck-ssh.command" }],
    },
  ];

  private sshClient: SshClient;

  constructor(sshClient: SshClient = defaultSshClient) {
    super();
    this.sshClient = sshClient;
  }

  config: Versioned<SshConfig> = new Versioned({
    version: 1,
    schema: sshConfigSchema,
  });

  result: Versioned<SshResult> = new Versioned({
    version: 1,
    schema: sshResultSchema,
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: sshAggregatedFields,
  });

  mergeResult(
    { existing, run }: { existing: SshAggregatedResult | undefined; run: HealthCheckRunForAggregation<SshResult> },
  ): SshAggregatedResult {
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

  /**
   * Create a connected SSH transport client.
   */
  protected async connect(
    { config: validatedConfig, signal }: { config: SshConfig; signal?: AbortSignal },
  ): Promise<ConnectedClient<SshTransportClient>> {
    // Parsed up front: a malformed pin is a config error (transport failure)
    // and must never silently disable verification.
    const hostKeyFingerprint = parseHostKeyFingerprint({
      fingerprint: validatedConfig.hostKeyFingerprint,
    });

    // Post-render guard: `host`/`username` are templatable strings, so their
    // presence cannot be checked at store time. The executor has already
    // rendered `{{ environment.* }}`; reject a render that collapsed to empty so
    // the run fails clearly instead of attempting an empty connection.
    const rendered = z
      .object({ host: renderedRequiredSchema, username: renderedRequiredSchema })
      .safeParse({
        host: validatedConfig.host,
        username: validatedConfig.username,
      });
    if (!rendered.success) {
      throw new Error(
        `Rendered SSH connection fields are empty (host/username). ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }

    // The SSH handshake (TCP connect + auth + channel ready) is a single
    // measurable phase up front; record it as connectMs. The per-command exec
    // time is filled in below as processingMs (last-command-wins).
    const connectStart = performance.now();
    const connection = await this.sshClient.connect({
      host: rendered.data.host,
      port: validatedConfig.port,
      username: rendered.data.username,
      password: validatedConfig.password,
      privateKey: validatedConfig.privateKey,
      passphrase: validatedConfig.passphrase,
      readyTimeout: validatedConfig.timeout,
      ...(hostKeyFingerprint ? { hostKeyFingerprint } : {}),
      ...(signal ? { signal: signal } : {}),
    });
    const timings: TransportTimings = {
      connectMs: Math.max(0, Math.round(performance.now() - connectStart)),
    };

    return {
      client: {
        exec: async (command: string): Promise<SshCommandResult> => {
          const start = performance.now();
          const result = await connection.exec(command);
          timings.processingMs = Math.max(
            0,
            Math.round(performance.now() - start),
          );
          return result;
        },
      },
      timings,
      close: async () => connection.end(),
    };
  }
}
