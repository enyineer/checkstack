import { z } from "zod";
import {
  MAX_HOSTNAME_CHARS,
  MAX_CREDENTIAL_CHARS,
  MAX_IDENTIFIER_CHARS,
  resolveOutboundCaIf,
} from "@checkstack/backend-api";
import {
  Versioned,
  configString,
  configNumber,
  configBoolean,
  secret,
  migrationChain,
} from "@checkstack/common";
import {
  HealthCheckStrategyBase,
  type HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  aggregatedCounter,
  mergeAverage,
  mergeRate,
  mergeCounter,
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
import { resolveGuardedTarget } from "@checkstack/net-probe-utils";
import { openMqttSession } from "./mqtt-session";
import {
  mqttTransportPlugin,
  type MqttRequest,
  type MqttResponse,
  type MqttTransportClient,
} from "./transport-client";

// ============================================================================
// SCHEMAS
// ============================================================================

export const mqttConfigSchema = baseStrategyConfigSchema.extend({
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "mqtt.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(1883)
    .describe("MQTT broker port: 1883 without TLS, 8883 with TLS"),
  tls: configBoolean({})
    .default(false)
    .describe("Connect with TLS (encrypted). TLS brokers usually listen on port 8883.")
    .meta({ title: "Use TLS" }),
  username: configString({})
    .max(MAX_IDENTIFIER_CHARS)
    .optional()
    .describe("Username (leave empty for an anonymous connection)"),
  password: secret({ id: "password" })
    .max(MAX_CREDENTIAL_CHARS)
    .optional()
    .describe("Password for the broker (leave empty for an anonymous connection)"),
  allowInsecureAuth: configBoolean({})
    .default(false)
    .describe(
      "Send the username and password even when the connection is not encrypted. Leave off unless you are testing a plain-text lab server.",
    )
    .meta({ title: "Allow authentication without TLS" }),
  verifyCertificate: configBoolean({})
    .default(true)
    .describe(
      "Fail the check when the server certificate cannot be verified. Turn off to monitor servers with a self-signed certificate; the certificate is still reported.",
    )
    .meta({ title: "Verify the certificate" }),
  trustCheckstackCertificates: configBoolean({})
    .default(true)
    .describe(
      "Also trust the certificates added under Settings > Outbound network > Trusted certificates (applies when TLS is used). The system root certificates stay trusted.",
    )
    .meta({ title: "Trust Checkstack's certificates" }),
  ...allowedHostsConfig,
});

export type MqttConfig = z.infer<typeof mqttConfigSchema>;

const renderedRequiredSchema = z.string().trim().min(1);

const mqttResultSchema = healthResultSchema({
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

type MqttResult = z.infer<typeof mqttResultSchema>;

const mqttAggregatedFields = {
  avgConnectionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
};

type MqttAggregatedResult = InferAggregatedResult<typeof mqttAggregatedFields>;

// ============================================================================
// STRATEGY
// ============================================================================

export class MqttHealthCheckStrategy extends HealthCheckStrategyBase<
  MqttConfig,
  MqttTransportClient,
  MqttResult,
  typeof mqttAggregatedFields
> {
  id = "mqtt";
  transport = mqttTransportPlugin;
  label = "MQTT";
  description =
    "Connect to an MQTT broker: TLS, sign-in, a publish and subscribe round trip and retained values";
  category = StrategyCategory.MESSAGING;
  connectionIsTheCheck = true;
  example = "the value of a topic";
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "mqtt",
      label: "MQTT broker",
      description: "Connect and send a message through the broker and back.",
      icon: "Radio",
      collectors: [
        { collectorId: "healthcheck-mqtt.session" },
        { collectorId: "healthcheck-mqtt.roundtrip" },
      ],
    },
  ];

  config: Versioned<MqttConfig> = new Versioned({
    version: 1,
    schema: mqttConfigSchema,
    migrations: migrationChain<z.input<typeof mqttConfigSchema>>(),
  });

  result: Versioned<MqttResult> = new Versioned({
    version: 1,
    schema: mqttResultSchema,
    migrations: migrationChain<z.input<typeof mqttResultSchema>>(),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: mqttAggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: MqttAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<MqttResult>;
  }): MqttAggregatedResult {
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

  protected async connect({
    config,
    signal,
  }: {
    config: MqttConfig;
    signal?: AbortSignal;
  }): Promise<ConnectedClient<MqttTransportClient>> {
    const host = renderedRequiredSchema.safeParse(config.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(config.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }
    const target = await resolveGuardedTarget({ host: host.data });
    const ca = config.tls
      ? await resolveOutboundCaIf({ trust: config.trustCheckstackCertificates })
      : undefined;
    const session = await openMqttSession({
      options: {
        ip: target.ip,
        host: host.data,
        port: config.port,
        secure: config.tls,
        username: config.username,
        password: config.password,
        allowInsecureAuth: config.allowInsecureAuth,
        rejectUnauthorized: config.verifyCertificate,
        ca,
        timeoutMs: config.timeout,
      },
    });
    const onAbort = () => {
      void session.close();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const timings: TransportTimings = {
      dnsMs: target.dnsMs,
      connectMs: session.info.connectMs,
    };

    const client: MqttTransportClient = {
      async exec(request: MqttRequest): Promise<MqttResponse> {
        const started = performance.now();
        try {
          switch (request.action) {
            case "session": {
              return { action: "session", session: session.info };
            }
            case "roundtrip": {
              return { action: "roundtrip", roundTrip: await session.roundTrip(request) };
            }
            case "read": {
              return { action: "read", read: await session.read(request) };
            }
          }
        } finally {
          timings.processingMs = Math.max(0, Math.round(performance.now() - started));
        }
      },
    };

    return {
      client,
      timings,
      close: async () => {
        signal?.removeEventListener("abort", onAbort);
        await session.close();
      },
    };
  }
}
