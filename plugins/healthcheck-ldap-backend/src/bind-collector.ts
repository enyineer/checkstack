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
import { ldapTransportPlugin, type LdapTransportClient } from "./transport-client";

const bindConfigSchema = z.object({});
export type BindConfig = z.infer<typeof bindConfigSchema>;

const bindResultSchema = healthResultSchema({
  bound: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Bound",
    "x-chart-true-label": "accepted",
    "x-chart-false-label": "not bound",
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
  resultCode: healthResultNumber({ "x-chart-label": "Bind result code" }).optional(),
  message: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Server message",
    "x-anomaly-enabled": false,
  }).optional(),
  skippedReason: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Why nothing was sent",
    "x-anomaly-enabled": false,
  }).optional(),
  starttlsRefusedCode: healthResultNumber({
    "x-chart-label": "StartTLS refusal code",
  }).optional(),
  bindTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Bind time",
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
export type BindResult = z.infer<typeof bindResultSchema>;

const bindAggregatedFields = {
  avgBindTimeMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg bind time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  boundRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Bind success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
};
export type BindAggregatedResult = InferAggregatedResult<typeof bindAggregatedFields>;

export const bindResultContract = defineCollectorResult({
  schema: bindResultSchema,
  assertable: {
    bound: { label: "Bound", symptom: "could not bind", kind: "boolean" },
    attempted: { label: "Credentials sent", symptom: "did not send credentials", kind: "boolean" },
    resultCode: { label: "Bind result code", symptom: "returned an unexpected result code", kind: "number" },
    message: { label: "Server message", symptom: "got an unexpected answer", kind: "string" },
    skippedReason: { label: "Why nothing was sent", symptom: "skipped sending credentials", kind: "string" },
    starttlsRefusedCode: { label: "StartTLS refusal code", symptom: "had StartTLS refused", kind: "number" },
    bindTimeMs: { label: "Bind time", symptom: "took too long to bind", kind: "duration", unit: "ms" },
    ...tlsSessionAssertable,
  },
  defaults: [{ field: "bound", operator: "isTrue" }],
});

/**
 * Reports the bind made when the check connected (simple bind with the bind
 * DN and password) and the TLS session. A rejected bind (49 invalid
 * credentials) or a refused StartTLS is the server's answer, so it is a
 * metric, never an error.
 */
export class BindCollector implements CollectorStrategy<
  LdapTransportClient,
  BindConfig,
  BindResult,
  typeof bindAggregatedFields
> {
  id = "bind";
  label = "LDAP bind";
  instanceNoun = { singular: "bind", plural: "binds" };
  description = "Bind result, bind time and TLS of the directory connection";
  supportedPlugins = [ldapTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: bindConfigSchema });
  result = new Versioned({ version: 1, schema: bindResultSchema });
  resultContract = bindResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: bindAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: BindConfig;
    client: LdapTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<BindResult>> {
    try {
      const response = await client.exec({ action: "bind" });
      if (response.action !== "bind") throw new Error("Unexpected transport response");
      const { bind } = response;
      return {
        result: {
          bound: bind.bound,
          attempted: bind.attempted,
          ...(bind.resultCode === undefined ? {} : { resultCode: bind.resultCode }),
          ...(bind.message === undefined ? {} : { message: bind.message }),
          ...(bind.skippedReason === undefined ? {} : { skippedReason: bind.skippedReason }),
          ...(bind.starttlsRefusedCode === undefined
            ? {}
            : { starttlsRefusedCode: bind.starttlsRefusedCode }),
          ...(bind.bindMs === undefined ? {} : { bindTimeMs: bind.bindMs }),
          ...tlsSessionResultValues({ peer: bind.tls }),
        },
      };
    } catch (error) {
      return {
        result: { bound: false, attempted: false, tlsEstablished: false },
        error: extractErrorMessage(error),
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: BindAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<BindResult>;
  }): BindAggregatedResult {
    const metadata = run.metadata;
    return {
      avgBindTimeMs: mergeAverage({
        existing: existing?.avgBindTimeMs,
        value: metadata?.bindTimeMs,
      }),
      boundRate: mergeRate({ existing: existing?.boundRate, success: metadata?.bound }),
    };
  }
}
