import { z } from "zod";
import { defineCollectorResult, extractErrorMessage } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  mergeRate,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
  tlsSessionAssertable,
  tlsSessionResultFields,
  tlsSessionResultValues,
} from "@checkstack/healthcheck-common";
import { mqttTransportPlugin, type MqttTransportClient } from "./transport-client";

const LATENCY = {
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "lower-is-better",
  "x-anomaly-sensitivity": 2,
  "x-anomaly-confirmation-window": 3,
  "x-anomaly-min-absolute-delta": 50,
  "x-anomaly-min-relative-delta": 0.5,
} as const;


const sessionConfigSchema = z.object({});
export type SessionConfig = z.infer<typeof sessionConfigSchema>;

const sessionResultSchema = healthResultSchema({
  accepted: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connection accepted",
    "x-chart-true-label": "accepted",
    "x-chart-false-label": "refused",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  refusalCode: healthResultNumber({ "x-chart-label": "Refusal code" }).optional(),
  refusalMessage: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Refusal",
    "x-anomaly-enabled": false,
  }).optional(),
  credentialsSent: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Credentials sent",
    "x-chart-true-label": "sent",
    "x-chart-false-label": "not sent",
    "x-anomaly-enabled": false,
  }),
  credentialsSkippedReason: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Why nothing was sent",
    "x-anomaly-enabled": false,
  }).optional(),
  connectMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Connect time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }),
  ...tlsSessionResultFields(),
});
export type SessionResult = z.infer<typeof sessionResultSchema>;

const sessionAggregatedFields = {
  avgConnectMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connect time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }),
  acceptedRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Accepted rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};
export type SessionAggregatedResult = InferAggregatedResult<typeof sessionAggregatedFields>;

export const sessionResultContract = defineCollectorResult({
  schema: sessionResultSchema,
  assertable: {
    accepted: { label: "Connection accepted", symptom: "was refused by the broker", kind: "boolean" },
    refusalCode: { label: "Refusal code", symptom: "was refused", kind: "number" },
    refusalMessage: { label: "Refusal", symptom: "was refused", kind: "string" },
    credentialsSent: { label: "Credentials sent", symptom: "did not send credentials", kind: "boolean" },
    credentialsSkippedReason: { label: "Why nothing was sent", symptom: "skipped sending credentials", kind: "string" },
    connectMs: { label: "Connect time", symptom: "took too long to connect", kind: "duration", unit: "ms" },
    ...tlsSessionAssertable,
  },
  defaults: [{ field: "accepted", operator: "isTrue" }],
});

/**
 * Reports whether the broker accepted the connection and the TLS session. A
 * CONNACK refusal (bad credentials, not authorized) is the broker's answer, so
 * it is a metric. Only an unreachable broker, a timeout or a bad certificate
 * fails the check.
 */
export class SessionCollector implements CollectorStrategy<
  MqttTransportClient,
  SessionConfig,
  SessionResult,
  typeof sessionAggregatedFields
> {
  id = "session";
  label = "MQTT connection";
  instanceNoun = { singular: "connection", plural: "connections" };
  description = "Broker connection, sign-in and TLS";
  supportedPlugins = [mqttTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: sessionConfigSchema });
  result = new Versioned({ version: 1, schema: sessionResultSchema });
  resultContract = sessionResultContract;
  aggregatedResult = new VersionedAggregated({ version: 1, fields: sessionAggregatedFields });

  async execute({
    client,
  }: {
    config: SessionConfig;
    client: MqttTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<SessionResult>> {
    try {
      const response = await client.exec({ action: "session" });
      if (response.action !== "session") throw new Error("Unexpected transport response");
      const { session } = response;
      return {
        result: {
          accepted: session.accepted,
          ...(session.refusalCode === undefined ? {} : { refusalCode: session.refusalCode }),
          ...(session.refusalMessage === undefined ? {} : { refusalMessage: session.refusalMessage }),
          credentialsSent: session.credentialsSent,
          ...(session.credentialsSkippedReason === undefined
            ? {}
            : { credentialsSkippedReason: session.credentialsSkippedReason }),
          connectMs: session.connectMs,
          ...tlsSessionResultValues({ peer: session.tls }),
        },
      };
    } catch (error) {
      return {
        result: { accepted: false, credentialsSent: false, connectMs: 0, tlsEstablished: false },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: SessionAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<SessionResult>;
  }): SessionAggregatedResult {
    const metadata = run.metadata;
    return {
      avgConnectMs: mergeAverage({ existing: existing?.avgConnectMs, value: metadata?.connectMs }),
      acceptedRate: mergeRate({ existing: existing?.acceptedRate, success: metadata?.accepted }),
    };
  }
}
