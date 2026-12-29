import { z } from "zod";
import {
  defineCollectorResult,
  field,
  type RuleState,
  Versioned,
  withConfigMeta,
} from "@checkstack/common";
import { maxEntries, MAX_TIMEOUT_MS } from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorResultWords,
  type CollectorStrategy,
  type CollectorRunContext,
  type InferAggregatedResult,
  mergeAverage,
  mergeRate,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  urlForInstanceName,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultJSONPath,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import {
  compileFlowRules,
  FLOW_RESPONSES_FIELD,
  flowStepsSchema,
  HTTP_FLOW_VERSION,
  httpStepsKind,
  type FlowStep,
} from "@checkstack/healthcheck-http-common";
import { secretEnvMappingSchema } from "@checkstack/secrets-common";
import { httpTransportPlugin, type HttpTransportClient } from "./transport-client";
import { FLOW_FAILURE_CLASS_LABELS, runFlow } from "./flow-runner";
import { describeFlowField } from "./flow-labels";
import { FLOW_RULE_STATES_FIELD, readRuleStates } from "./flow-rule-states";
import { describeFlowResult } from "./flow-words";

// ============================================================================
// CONFIGURATION
// ============================================================================

const flowConfigSchema = z
  .object({
    version: z
      .number()
      .int()
      .min(HTTP_FLOW_VERSION)
      .max(HTTP_FLOW_VERSION)
      .default(HTTP_FLOW_VERSION)
      .describe("Version of the flow format. Always 1 for now.")
      .meta({ title: "Format version" }),
    steps: field
      .custom(httpStepsKind, {
        label: "Steps",
        description:
          "The requests, in order. A later request can use a value that an earlier one saved, for example a sign-in token.",
      })
      .describe(
        "The requests, in order. A later request can use a value that an earlier one saved, for example a sign-in token.",
      ),
    timeout: z
      .number()
      .int()
      .min(1000)
      .max(MAX_TIMEOUT_MS)
      .default(60_000)
      .describe(
        "How long the whole flow may take, in milliseconds. Delays, requests and redirects share this one budget; each request gets at most what is left.",
      )
      .meta({ title: "Flow timeout" }),
    secretEnv: withConfigMeta({
      schema: maxEntries({ schema: secretEnvMappingSchema }),
      // The step editor keeps this mapping in step with the steps' secret
      // pickers, so the form does not show it as a separate field.
      meta: { "x-secret-env": true, "x-hidden": true },
    })
      .optional()
      .describe(
        'Secrets the steps may use, e.g. { "API_PASSWORD": "${{ secrets.api_password }}" }. Write ${{ env.API_PASSWORD }} in a URL, header or body. Their values are hidden in traces and run output.',
      )
      .meta({ title: "Secrets" }),
  })
  .superRefine((config, context) => {
    const known = new Set(Object.keys(config.secretEnv ?? {}));
    for (const [stepIndex, step] of config.steps.entries()) {
      const texts = [
        { text: step.url, path: ["steps", stepIndex, "url"] },
        ...(step.headers ?? []).map((header, headerIndex) => ({
          text: header.value,
          path: ["steps", stepIndex, "headers", headerIndex, "value"],
        })),
        ...(step.body === undefined
          ? []
          : [{ text: step.body, path: ["steps", stepIndex, "body"] }]),
      ];
      for (const { text, path } of texts) {
        for (const match of text.matchAll(/\$\{\{\s*env\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)) {
          const name = match[1] ?? "";
          if (!known.has(name)) {
            context.addIssue({
              code: "custom",
              message: `\${{ env.${name} }} needs "${name}" in the flow's secrets.`,
              path,
            });
          }
        }
      }
    }
  });

export type FlowConfig = z.infer<typeof flowConfigSchema>;

// ============================================================================
// RESULT
// ============================================================================

const flowResultSchema = healthResultSchema({
  success: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Flow completed",
    "x-chart-true-label": "completed",
    "x-chart-false-label": "stopped",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
  }),
  stepsPassed: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Steps passed",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }),
  stepsTotal: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Steps",
    "x-chart-priority": 90,
    "x-anomaly-enabled": false,
  }),
  totalMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Flow duration",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 100,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  failedStep: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Failed step",
    "x-anomaly-enabled": false,
  }).optional(),
  failureClass: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Kind of failure",
    "x-anomaly-enabled": false,
  }).optional(),
  failureReason: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Failure reason",
    "x-anomaly-enabled": false,
  }).optional(),
  /** Masked, size-capped per-step trace (JSON) for the run viewer. */
  trace: healthResultJSONPath({
    "x-ephemeral": true,
    "x-chart-label": "Step trace",
  }),
  /** Masked per-step responses the step assertions read; never stored or shown. */
  responses: healthResultJSONPath({
    "x-ephemeral": true,
    "x-uncaptured": true,
    "x-chart-label": "Step responses",
  }),
  /** How the step rules ended on the unmasked responses; never stored or shown. */
  [FLOW_RULE_STATES_FIELD]: healthResultJSONPath({
    "x-ephemeral": true,
    "x-uncaptured": true,
    "x-chart-label": "Step rule states",
  }).optional(),
});

export type FlowResult = z.infer<typeof flowResultSchema>;

const baseContract = defineCollectorResult({
  schema: flowResultSchema,
  assertable: {
    success: { label: "Flow completed", symptom: "did not complete its flow", kind: "boolean" },
    stepsPassed: { label: "Steps passed", symptom: "passed too few steps", kind: "number" },
    stepsTotal: { label: "Steps", symptom: "ran an unexpected number of steps", kind: "number" },
    totalMs: { label: "Flow duration", symptom: "took too long", kind: "duration", unit: "ms" },
    failedStep: { label: "Failed step", symptom: "failed at a step", kind: "string" },
    failureClass: {
      label: "Kind of failure",
      symptom: "failed in an unexpected way",
      kind: "string",
      enumLabels: FLOW_FAILURE_CLASS_LABELS,
      description:
        "assertion, extract, transport, timeout or config: what stopped the flow.",
    },
    failureReason: { label: "Failure reason", symptom: "failed for an unexpected reason", kind: "string" },
  },
  // The per-step rules are compiled from the steps themselves.
  defaults: [],
});

/** The contract, also labeling the flattened `steps.<id>.<metric>` fields. */
export const flowResultContract: typeof baseContract = {
  ...baseContract,
  describeField: (name) =>
    baseContract.describeField(name) ?? describeFlowField({ field: name }),
};

const flowAggregatedFields = {
  avgTotalMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg flow duration",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 100,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Flow success rate",
    "x-chart-unit": "%",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 2,
  }),
};

type FlowAggregatedResult = InferAggregatedResult<typeof flowAggregatedFields>;

function contextOf({
  runContext,
}: {
  runContext: CollectorRunContext | undefined;
}) {
  return {
    environment: runContext?.environment?.fields ?? {},
    check: runContext?.check ?? {},
    system: runContext?.system ?? {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// ============================================================================
// COLLECTOR
// ============================================================================

/**
 * Multi-step HTTP check: log in, take a token, call an authorized endpoint.
 * Every request goes through the strategy's guarded transport, so SSRF deny
 * ranges, proxy, trusted CAs and mTLS apply to each step and each redirect.
 */
export class FlowCollector
  implements
    CollectorStrategy<HttpTransportClient, FlowConfig, FlowResult, typeof flowAggregatedFields>
{
  id = "flow";
  label = "Multi-step HTTP request";
  instanceNoun = { singular: "flow", plural: "flows" };
  description =
    "Run several HTTP requests in order, pass values from one to the next, and check each step";

  supportedPlugins = [httpTransportPlugin];

  allowMultiple = true;

  config = new Versioned({ version: 1, schema: flowConfigSchema });
  result = new Versioned({ version: 1, schema: flowResultSchema });
  resultContract = flowResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: flowAggregatedFields,
  });

  describeInstance({
    config,
  }: {
    config: FlowConfig | undefined;
    result: FlowResult | undefined;
  }): string | undefined {
    const first = config?.steps[0];
    if (!config || !first) return undefined;
    const url = urlForInstanceName({ url: first.url });
    const count = config.steps.length;
    return `${first.method} ${url ?? first.url} (${count} step${count === 1 ? "" : "s"})`;
  }

  /** Names the steps as the check does: "Check out: status code", never `steps.check_out.statusCode`. */
  describeResult({
    config,
    result,
    fields,
    error,
  }: {
    config: FlowConfig | undefined;
    result: Record<string, unknown>;
    fields: ReadonlyArray<{ field: string; jsonPath?: string }>;
    error?: string;
  }): CollectorResultWords {
    const steps = flowStepsSchema.safeParse(config?.steps);
    return describeFlowResult({
      steps: steps.success ? steps.data : [],
      result,
      fields,
      ...(error ? { error } : {}),
    });
  }

  /** The per-step rules, graded with the run's own rules by the stock evaluator. */
  compileAssertions({
    config,
    result,
  }: {
    config: unknown;
    result: Record<string, unknown>;
  }): ReadonlyArray<unknown> {
    const steps = flowStepsSchema.safeParse(isRecord(config) ? config.steps : undefined);
    // Steps nobody can read still leave the flow's own word on whether it ran.
    if (!steps.success) return compileFlowRules({ steps: [] });
    return compileFlowRules({
      steps: steps.data,
      skippedStepIds: steps.data
        .filter((step) => result[`steps.${step.id}.skipped`] === true)
        .map((step) => step.id),
    });
  }

  /** The step rules were graded on the unmasked responses while the flow ran. */
  settledRuleStates({
    config,
    result,
  }: {
    config: unknown;
    result: Record<string, unknown>;
  }): Readonly<Record<string, RuleState>> {
    const steps = flowStepsSchema.safeParse(isRecord(config) ? config.steps : undefined);
    if (!steps.success) return {};
    return readRuleStates({
      text: result[FLOW_RULE_STATES_FIELD],
      rules: compileFlowRules({ steps: steps.data }),
    });
  }

  /** "Run up to this step": keep the steps through `stepId`. */
  limitToStep({
    config,
    stepId,
  }: {
    config: FlowConfig;
    stepId: string;
  }): FlowConfig {
    const raw: unknown = config;
    if (!isRecord(raw) || !Array.isArray(raw.steps)) return config;
    const index = raw.steps.findIndex(
      (step: unknown) => isRecord(step) && step.id === stepId,
    );
    if (index === -1) return config;
    return { ...config, steps: config.steps.slice(0, index + 1) };
  }

  async execute({
    config,
    client,
    runContext,
    secretEnv,
    registerSecretValue,
    signal,
  }: {
    config: FlowConfig;
    client: HttpTransportClient;
    pluginId: string;
    runContext?: CollectorRunContext;
    secretEnv?: Record<string, string>;
    registerSecretValue?: (value: string) => void;
    signal?: AbortSignal;
  }): Promise<CollectorResult<FlowResult>> {
    const parsedSteps = flowStepsSchema.safeParse(config.steps);
    if (!parsedSteps.success) {
      return {
        result: {
          success: false,
          stepsPassed: 0,
          stepsTotal: config.steps.length,
          totalMs: 0,
          failureClass: "config",
          failureReason: parsedSteps.error.issues[0]?.message ?? "The flow is invalid.",
          trace: "{}",
          responses: "{}",
        },
        error: {
          message: `The flow is invalid: ${parsedSteps.error.issues[0]?.message ?? "see the steps"}`,
          kind: "config",
          retryable: false,
        },
      };
    }
    const steps: FlowStep[] = parsedSteps.data;
    const output = await runFlow({
      steps,
      client,
      timeoutMs: config.timeout,
      ...(secretEnv ? { envValues: secretEnv } : {}),
      context: contextOf({ runContext }),
      ...(registerSecretValue ? { registerSecretValue } : {}),
      ...(signal ? { signal } : {}),
    });
    return {
      result: {
        // Flattened per-step metrics: `steps.<id>.statusCode` and friends.
        ...output.flat,
        success: output.success,
        stepsPassed: output.stepsPassed,
        stepsTotal: output.stepsTotal,
        totalMs: output.totalMs,
        ...(output.failedStep === undefined ? {} : { failedStep: output.failedStep }),
        ...(output.failureClass === undefined ? {} : { failureClass: output.failureClass }),
        ...(output.failureReason === undefined ? {} : { failureReason: output.failureReason }),
        trace: output.trace,
        [FLOW_RESPONSES_FIELD]: output.responses,
        [FLOW_RULE_STATES_FIELD]: output.ruleStates,
      },
      ...(output.error ? { error: output.error } : {}),
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: FlowAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<FlowResult>;
  }): FlowAggregatedResult {
    return {
      avgTotalMs: mergeAverage({
        existing: existing?.avgTotalMs,
        value: run.metadata?.totalMs,
      }),
      successRate: mergeRate({
        existing: existing?.successRate,
        success: run.metadata?.success,
      }),
    };
  }
}
