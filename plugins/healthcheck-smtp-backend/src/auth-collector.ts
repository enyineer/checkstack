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
} from "@checkstack/healthcheck-common";
import {
  smtpTransportPlugin,
  type SmtpTransportClient,
} from "./transport-client";

const authConfigSchema = z.object({});
export type AuthConfig = z.infer<typeof authConfigSchema>;

const authResultSchema = healthResultSchema({
  authenticated: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Signed in",
    "x-chart-true-label": "accepted",
    "x-chart-false-label": "rejected",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  attempted: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Credentials sent",
    "x-chart-true-label": "sent",
    "x-chart-false-label": "not sent",
    "x-anomaly-enabled": false,
  }),
  authCode: healthResultNumber({ "x-chart-label": "AUTH reply code" }).optional(),
  authMessage: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "AUTH reply",
    "x-anomaly-enabled": false,
  }).optional(),
  mechanism: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Mechanism",
    "x-anomaly-enabled": false,
  }).optional(),
  skippedReason: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Why nothing was sent",
    "x-anomaly-enabled": false,
  }).optional(),
  authMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Sign-in time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }).optional(),
});

export type AuthResult = z.infer<typeof authResultSchema>;

const authAggregatedFields = {
  avgAuthMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg sign-in time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  authRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Sign-in success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};

export type AuthAggregatedResult = InferAggregatedResult<
  typeof authAggregatedFields
>;

export const authResultContract = defineCollectorResult({
  schema: authResultSchema,
  assertable: {
    authenticated: { label: "Signed in", symptom: "could not sign in", kind: "boolean" },
    attempted: { label: "Credentials sent", symptom: "did not send credentials", kind: "boolean" },
    authCode: { label: "AUTH reply code", symptom: "got an unexpected AUTH reply", kind: "number" },
    authMessage: { label: "AUTH reply", symptom: "got an unexpected AUTH reply", kind: "string" },
    mechanism: { label: "Mechanism", symptom: "used an unexpected sign-in mechanism", kind: "string" },
    skippedReason: { label: "Why nothing was sent", symptom: "skipped sending credentials", kind: "string" },
    authMs: { label: "Sign-in time", symptom: "took too long to sign in", kind: "duration", unit: "ms" },
  },
  defaults: [{ field: "authenticated", operator: "isTrue" }],
});

/**
 * Signs in with the strategy's username and password (AUTH PLAIN or LOGIN).
 * The server's answer, including a 535 rejection, is a metric. Credentials
 * are only sent over an encrypted connection unless the strategy allows it.
 */
export class AuthCollector implements CollectorStrategy<
  SmtpTransportClient,
  AuthConfig,
  AuthResult,
  typeof authAggregatedFields
> {
  id = "auth";
  label = "SMTP sign-in";
  instanceNoun = { singular: "sign-in", plural: "sign-ins" };
  description =
    "Sign in with the configured credentials and report whether the server accepted them";

  supportedPlugins = [smtpTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: authConfigSchema });
  result = new Versioned({ version: 1, schema: authResultSchema });
  resultContract = authResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: authAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: AuthConfig;
    client: SmtpTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<AuthResult>> {
    try {
      const response = await client.exec({ action: "auth" });
      if (response.action !== "auth") {
        throw new Error("Unexpected transport response");
      }
      const { auth } = response;
      return {
        result: {
          authenticated: auth.authenticated,
          attempted: auth.attempted,
          ...(auth.code === undefined ? {} : { authCode: auth.code }),
          ...(auth.message === undefined ? {} : { authMessage: auth.message }),
          ...(auth.mechanism === undefined ? {} : { mechanism: auth.mechanism }),
          ...(auth.skippedReason === undefined
            ? {}
            : { skippedReason: auth.skippedReason }),
          ...(auth.authMs === undefined ? {} : { authMs: auth.authMs }),
        },
      };
    } catch (error) {
      return {
        result: { authenticated: false, attempted: false },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: AuthAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<AuthResult>;
  }): AuthAggregatedResult {
    const metadata = run.metadata;
    return {
      avgAuthMs: mergeAverage({
        existing: existing?.avgAuthMs,
        value: metadata?.authMs,
      }),
      authRate: mergeRate({
        existing: existing?.authRate,
        success: metadata?.authenticated,
      }),
    };
  }
}
