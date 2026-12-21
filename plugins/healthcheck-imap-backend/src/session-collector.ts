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
  imapTransportPlugin,
  type ImapTransportClient,
} from "./transport-client";

const sessionConfigSchema = z.object({});
export type SessionConfig = z.infer<typeof sessionConfigSchema>;

const sessionResultSchema = healthResultSchema({
  ready: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Ready",
    "x-chart-true-label": "ready",
    "x-chart-false-label": "not ready",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  authenticated: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Signed in",
    "x-chart-true-label": "accepted",
    "x-chart-false-label": "not signed in",
    "x-chart-priority": 25,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  authAttempted: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Credentials sent",
    "x-chart-true-label": "sent",
    "x-chart-false-label": "not sent",
    "x-anomaly-enabled": false,
  }),
  authResponse: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Server's login answer",
    "x-anomaly-enabled": false,
  }).optional(),
  authSkippedReason: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Why nothing was sent",
    "x-anomaly-enabled": false,
  }).optional(),
  greeting: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Greeting",
    "x-anomaly-enabled": false,
  }).optional(),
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
    "x-anomaly-enabled": false,
  }).optional(),
  connectMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Connect time",
    "x-chart-unit": "ms",
    "x-chart-priority": 12,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }).optional(),
  loginMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Sign-in time",
    "x-chart-unit": "ms",
    "x-chart-priority": 11,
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
    ready: { label: "Ready", symptom: "is not ready", kind: "boolean" },
    authenticated: { label: "Signed in", symptom: "could not sign in", kind: "boolean" },
    authAttempted: { label: "Credentials sent", symptom: "did not send credentials", kind: "boolean" },
    authResponse: { label: "Server's login answer", symptom: "got an unexpected login answer", kind: "string" },
    authSkippedReason: { label: "Why nothing was sent", symptom: "skipped signing in", kind: "string" },
    greeting: { label: "Greeting", symptom: "sent an unexpected greeting", kind: "string" },
    capabilities: { label: "Capabilities", symptom: "offers unexpected capabilities", kind: "list" },
    supportsStarttls: { label: "Offers STARTTLS", symptom: "does not offer STARTTLS", kind: "boolean" },
    connectMs: { label: "Connect time", symptom: "took too long to connect", kind: "duration", unit: "ms" },
    loginMs: { label: "Sign-in time", symptom: "took too long to sign in", kind: "duration", unit: "ms" },
    responseTimeMs: { label: "Session setup time", symptom: "took too long to set up the session", kind: "duration", unit: "ms" },
    ...tlsSessionAssertable,
  },
  defaults: [{ field: "ready", operator: "isTrue" }],
});

/**
 * Reports how connecting and signing in went: greeting, capabilities, TLS
 * with its certificate and the server's login answer. A refused login or a
 * server without STARTTLS is the server's answer, so it is a metric, never
 * an error.
 */
export class SessionCollector implements CollectorStrategy<
  ImapTransportClient,
  SessionConfig,
  SessionResult,
  typeof sessionAggregatedFields
> {
  id = "session";
  label = "IMAP session";
  instanceNoun = { singular: "session", plural: "sessions" };
  description =
    "Connect, TLS and sign-in of the mailbox server";

  supportedPlugins = [imapTransportPlugin];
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
    client: ImapTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<SessionResult>> {
    try {
      const response = await client.exec({ action: "session" });
      if (response.action !== "session") {
        throw new Error("Unexpected transport response");
      }
      const { session } = response;
      return {
        result: {
          ready: !session.starttlsMissing && (session.authAttempted ? session.authenticated : true),
          authenticated: session.authenticated,
          authAttempted: session.authAttempted,
          ...(session.authResponse === undefined ? {} : { authResponse: session.authResponse }),
          ...(session.authSkippedReason === undefined
            ? {}
            : { authSkippedReason: session.authSkippedReason }),
          ...(session.greeting === undefined ? {} : { greeting: session.greeting }),
          capabilities: session.capabilities,
          ...(session.supportsStarttls === undefined
            ? {}
            : { supportsStarttls: session.supportsStarttls }),
          connectMs: session.connectMs,
          ...(session.loginMs === undefined ? {} : { loginMs: session.loginMs }),
          responseTimeMs: session.connectMs + (session.loginMs ?? 0),
          ...tlsSessionResultValues({ peer: session.tls }),
        },
      };
    } catch (error) {
      return {
        result: { ready: false, authenticated: false, authAttempted: false, tlsEstablished: false },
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
