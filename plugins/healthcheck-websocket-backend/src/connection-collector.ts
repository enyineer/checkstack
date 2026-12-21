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
import {
  webSocketTransportPlugin,
  type WebSocketTransportClient,
} from "./transport-client";

const LATENCY = {
  "x-anomaly-enabled": true,
  "x-anomaly-direction": "lower-is-better",
  "x-anomaly-sensitivity": 2,
  "x-anomaly-confirmation-window": 3,
  "x-anomaly-min-absolute-delta": 50,
  "x-anomaly-min-relative-delta": 0.5,
} as const;


const connectionConfigSchema = z.object({});
export type ConnectionConfig = z.infer<typeof connectionConfigSchema>;

const connectionResultSchema = healthResultSchema({
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Upgraded",
    "x-chart-true-label": "connected",
    "x-chart-false-label": "refused",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  upgradeStatus: healthResultNumber({ "x-chart-label": "Handshake HTTP status" }).optional(),
  subprotocol: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Subprotocol",
    "x-anomaly-enabled": false,
  }).optional(),
  viaProxy: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Through proxy",
    "x-chart-true-label": "proxied",
    "x-chart-false-label": "direct",
    "x-anomaly-enabled": false,
  }),
  connectMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Connect time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }),
  ...tlsSessionResultFields(),
});
export type ConnectionResult = z.infer<typeof connectionResultSchema>;

const connectionAggregatedFields = {
  avgConnectMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connect time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }),
  connectedRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Connected rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};
export type ConnectionAggregatedResult = InferAggregatedResult<typeof connectionAggregatedFields>;

export const connectionResultContract = defineCollectorResult({
  schema: connectionResultSchema,
  assertable: {
    connected: { label: "Upgraded", symptom: "could not upgrade to a WebSocket", kind: "boolean" },
    upgradeStatus: { label: "Handshake HTTP status", symptom: "got an unexpected handshake status", kind: "number" },
    subprotocol: { label: "Subprotocol", symptom: "negotiated an unexpected subprotocol", kind: "string" },
    viaProxy: { label: "Through proxy", symptom: "went through an unexpected proxy", kind: "boolean" },
    connectMs: { label: "Connect time", symptom: "took too long to connect", kind: "duration", unit: "ms" },
    ...tlsSessionAssertable,
  },
  defaults: [{ field: "connected", operator: "isTrue" }],
});

/**
 * Reports the WebSocket handshake. A server that answers the upgrade with 401,
 * 403 or 404 has completed the request: the status is a metric. An
 * unreachable server, a timeout or an untrusted certificate fails the check.
 */
export class ConnectionCollector implements CollectorStrategy<
  WebSocketTransportClient,
  ConnectionConfig,
  ConnectionResult,
  typeof connectionAggregatedFields
> {
  id = "connection";
  label = "WebSocket connection";
  instanceNoun = { singular: "connection", plural: "connections" };
  description = "Handshake result, subprotocol and TLS";
  supportedPlugins = [webSocketTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: connectionConfigSchema });
  result = new Versioned({ version: 1, schema: connectionResultSchema });
  resultContract = connectionResultContract;
  aggregatedResult = new VersionedAggregated({ version: 1, fields: connectionAggregatedFields });

  async execute({
    client,
  }: {
    config: ConnectionConfig;
    client: WebSocketTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<ConnectionResult>> {
    try {
      const response = await client.exec({ action: "session" });
      if (response.action !== "session") throw new Error("Unexpected transport response");
      const { session } = response;
      return {
        result: {
          connected: session.connected,
          ...(session.upgradeStatus === undefined ? {} : { upgradeStatus: session.upgradeStatus }),
          ...(session.subprotocol === undefined ? {} : { subprotocol: session.subprotocol }),
          viaProxy: session.viaProxy,
          connectMs: session.connectMs,
          ...tlsSessionResultValues({ peer: session.tls }),
          // Through a proxy the certificate is not reachable, but the session is encrypted.
          ...(session.secure && session.tls === undefined ? { tlsEstablished: true } : {}),
        },
      };
    } catch (error) {
      return {
        result: { connected: false, viaProxy: false, connectMs: 0, tlsEstablished: false },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: ConnectionAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<ConnectionResult>;
  }): ConnectionAggregatedResult {
    const metadata = run.metadata;
    return {
      avgConnectMs: mergeAverage({ existing: existing?.avgConnectMs, value: metadata?.connectMs }),
      connectedRate: mergeRate({ existing: existing?.connectedRate, success: metadata?.connected }),
    };
  }
}
