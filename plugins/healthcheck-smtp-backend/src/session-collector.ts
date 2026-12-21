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
  healthResultArray,
  healthResultBoolean,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
  tlsSessionAssertable,
  tlsSessionResultFields,
  tlsSessionResultValues,
} from "@checkstack/healthcheck-common";
import {
  smtpTransportPlugin,
  type SmtpTransportClient,
} from "./transport-client";

const sessionConfigSchema = z.object({});
export type SessionConfig = z.infer<typeof sessionConfigSchema>;

const sessionResultSchema = healthResultSchema({
  ready: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Ready for mail",
    "x-chart-true-label": "ready",
    "x-chart-false-label": "not ready",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  bannerCode: healthResultNumber({
    "x-chart-label": "Banner code",
  }).optional(),
  banner: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Banner",
    "x-anomaly-enabled": false,
  }).optional(),
  ehloCode: healthResultNumber({ "x-chart-label": "EHLO code" }).optional(),
  capabilities: healthResultArray({
    "x-chart-type": "text",
    "x-chart-label": "Capabilities",
    "x-anomaly-enabled": false,
  }).optional(),
  supportsStarttls: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Offers STARTTLS",
    "x-chart-true-label": "offered",
    "x-chart-false-label": "not offered",
    "x-chart-priority": 35,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }).optional(),
  starttlsCode: healthResultNumber({
    "x-chart-label": "STARTTLS reply code",
  }).optional(),
  authMechanisms: healthResultArray({
    "x-chart-type": "text",
    "x-chart-label": "AUTH mechanisms",
    "x-anomaly-enabled": false,
  }).optional(),
  maxMessageSizeBytes: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Maximum message size",
    "x-chart-unit": "bytes",
    "x-anomaly-enabled": false,
  }).optional(),
  greetingMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Time to banner",
    "x-chart-unit": "ms",
    "x-chart-priority": 12,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }).optional(),
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Session setup time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }).optional(),
  ...tlsSessionResultFields(),
});

export type SessionResult = z.infer<typeof sessionResultSchema>;

const sessionAggregatedFields = {
  avgResponseTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg session setup time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  readyRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Ready rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};

export type SessionAggregatedResult = InferAggregatedResult<
  typeof sessionAggregatedFields
>;

export const sessionResultContract = defineCollectorResult({
  schema: sessionResultSchema,
  assertable: {
    ready: { label: "Ready for mail", symptom: "is not ready for mail", kind: "boolean" },
    bannerCode: { label: "Banner code", symptom: "got an unexpected banner code", kind: "number" },
    banner: { label: "Banner", symptom: "sent an unexpected banner", kind: "string" },
    ehloCode: { label: "EHLO code", symptom: "got an unexpected EHLO reply", kind: "number" },
    capabilities: { label: "Capabilities", symptom: "offers unexpected capabilities", kind: "list" },
    supportsStarttls: { label: "Offers STARTTLS", symptom: "does not offer STARTTLS", kind: "boolean" },
    starttlsCode: { label: "STARTTLS reply code", symptom: "got an unexpected STARTTLS reply", kind: "number" },
    authMechanisms: { label: "AUTH mechanisms", symptom: "offers unexpected sign-in mechanisms", kind: "list" },
    maxMessageSizeBytes: { label: "Maximum message size", symptom: "allows an unexpected message size", kind: "bytes", unit: "bytes" },
    greetingMs: { label: "Time to banner", symptom: "took too long to send its banner", kind: "duration", unit: "ms" },
    responseTimeMs: { label: "Session setup time", symptom: "took too long to set up the session", kind: "duration", unit: "ms" },
    ...tlsSessionAssertable,
  },
  defaults: [{ field: "ready", operator: "isTrue" }],
});

/**
 * Reports what the server said when we connected: the banner, the EHLO
 * capabilities, and the TLS session (STARTTLS or implicit TLS) with its
 * certificate. A 421/554 banner or a refused STARTTLS is a completed
 * conversation, so it is a metric, never an error.
 */
export class SessionCollector implements CollectorStrategy<
  SmtpTransportClient,
  SessionConfig,
  SessionResult,
  typeof sessionAggregatedFields
> {
  id = "session";
  label = "SMTP session";
  instanceNoun = { singular: "session", plural: "sessions" };
  description =
    "Banner, EHLO capabilities and TLS of the mail server";

  supportedPlugins = [smtpTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: sessionConfigSchema });
  result = new Versioned({ version: 1, schema: sessionResultSchema });
  resultContract = sessionResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: sessionAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: SessionConfig;
    client: SmtpTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<SessionResult>> {
    try {
      const response = await client.exec({ action: "session" });
      if (response.action !== "session") {
        throw new Error("Unexpected transport response");
      }
      const { session } = response;
      const ready = session.bannerCode === 220 && session.ehloCode !== undefined && session.ehloCode >= 200 && session.ehloCode < 300;
      return {
        result: {
          ready,
          bannerCode: session.bannerCode,
          banner: session.banner,
          ...(session.ehloCode === undefined ? {} : { ehloCode: session.ehloCode }),
          capabilities: session.capabilities,
          supportsStarttls: session.supportsStarttls,
          ...(session.starttlsCode === undefined
            ? {}
            : { starttlsCode: session.starttlsCode }),
          authMechanisms: session.authMechanisms,
          ...(session.maxMessageSizeBytes === undefined
            ? {}
            : { maxMessageSizeBytes: session.maxMessageSizeBytes }),
          greetingMs: session.greetingMs,
          responseTimeMs: session.greetingMs + (session.ehloMs ?? 0),
          ...tlsSessionResultValues({ peer: session.tls }),
        },
      };
    } catch (error) {
      return {
        result: { ready: false, tlsEstablished: false },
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
      avgResponseTimeMs: mergeAverage({
        existing: existing?.avgResponseTimeMs,
        value: metadata?.responseTimeMs,
      }),
      readyRate: mergeRate({
        existing: existing?.readyRate,
        success: metadata?.ready,
      }),
    };
  }
}
