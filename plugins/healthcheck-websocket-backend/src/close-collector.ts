import { z } from "zod";
import {
  defineCollectorResult,
  extractErrorMessage,
  field,
  Versioned,
} from "@checkstack/common";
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

const waitMsField = ({ fallback }: { fallback: number }) =>
  field
    .duration({
      label: "Wait",
      description: "How long to wait",
      storedAs: "ms",
      presets: ["1s", "3s", "5s", "10s", "30s"],
      min: "100ms",
      max: "2m",
      integer: true,
    })
    .default(fallback);

const closeConfigSchema = z.object({
  waitMs: waitMsField({ fallback: 3000 }),
});
export type CloseConfig = z.infer<typeof closeConfigSchema>;

const closeResultSchema = healthResultSchema({
  closed: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Closed cleanly",
    "x-chart-true-label": "closed",
    "x-chart-false-label": "still open",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  closeCode: healthResultNumber({ "x-chart-label": "Close code" }).optional(),
  closeReason: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Close reason",
    "x-anomaly-enabled": false,
  }).optional(),
  closedByServer: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Closed by the server first",
    "x-chart-true-label": "server",
    "x-chart-false-label": "us",
    "x-anomaly-enabled": false,
  }),
  closeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Close time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }).optional(),
});
export type CloseResult = z.infer<typeof closeResultSchema>;

const closeAggregatedFields = {
  avgCloseMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg close time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    ...LATENCY,
  }),
  closedRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Clean close rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};
export type CloseAggregatedResult = InferAggregatedResult<typeof closeAggregatedFields>;

export const closeResultContract = defineCollectorResult({
  schema: closeResultSchema,
  assertable: {
    closed: { label: "Closed cleanly", symptom: "did not close cleanly", kind: "boolean" },
    closeCode: { label: "Close code", symptom: "closed with an unexpected code", kind: "number" },
    closeReason: { label: "Close reason", symptom: "closed for an unexpected reason", kind: "string" },
    closedByServer: { label: "Closed by the server first", symptom: "was closed by the server first", kind: "boolean" },
    closeMs: { label: "Close time", symptom: "took too long to close", kind: "duration", unit: "ms" },
  },
  defaults: [],
});

/**
 * Closes the connection with code 1000 and reports the code the server
 * answers. The connection is closed after every message item is done, wherever
 * this item stands in the check. A server that closes first, or with an abnormal
 * code, is a metric.
 */
export class CloseCollector implements CollectorStrategy<
  WebSocketTransportClient,
  CloseConfig,
  CloseResult,
  typeof closeAggregatedFields
> {
  id = "close";
  label = "WebSocket close";
  instanceNoun = { singular: "close check", plural: "close checks" };
  description = "Close the connection and report the close code";
  supportedPlugins = [webSocketTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: closeConfigSchema });
  result = new Versioned({ version: 1, schema: closeResultSchema });
  resultContract = closeResultContract;
  aggregatedResult = new VersionedAggregated({ version: 1, fields: closeAggregatedFields });

  async execute({
    config,
    client,
  }: {
    config: CloseConfig;
    client: WebSocketTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<CloseResult>> {
    try {
      const response = await client.exec({ action: "close", waitMs: config.waitMs });
      if (response.action !== "close") throw new Error("Unexpected transport response");
      const { close } = response;
      return {
        result: {
          closed: close.closed,
          ...(close.closeCode === undefined ? {} : { closeCode: close.closeCode }),
          ...(close.closeReason === undefined ? {} : { closeReason: close.closeReason }),
          closedByServer: close.closedByServer,
          ...(close.closeMs === undefined ? {} : { closeMs: close.closeMs }),
        },
      };
    } catch (error) {
      return {
        result: { closed: false, closedByServer: false },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: CloseAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<CloseResult>;
  }): CloseAggregatedResult {
    const metadata = run.metadata;
    return {
      avgCloseMs: mergeAverage({ existing: existing?.avgCloseMs, value: metadata?.closeMs }),
      closedRate: mergeRate({ existing: existing?.closedRate, success: metadata?.closed }),
    };
  }
}
