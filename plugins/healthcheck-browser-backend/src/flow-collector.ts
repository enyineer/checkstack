import { z } from "zod";
import { maxEntries } from "@checkstack/backend-api";
import {
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  mergeAverage,
  mergeRate,
  type CollectorConfigIssue,
  type CollectorResult,
  type CollectorRunContext,
  type CollectorStrategy,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultJSONPath,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import {
  defineCollectorResult,
  extractErrorMessage,
  Versioned,
  withConfigMeta,
  unknownName,
} from "@checkstack/common";
import { maskSecrets, secretEnvMappingSchema } from "@checkstack/secrets-common";
import {
  browserStepsConfigSchema,
  stepLabel,
  type BrowserStep,
} from "@checkstack/healthcheck-browser-common";
import { BrowserUnavailableError } from "./execute";
import {
  
  type FinalEvent,
  type Screenshot,
  type Snapshot,
  type StepResult,
} from "./protocol";
import { BrowserCapacityError } from "./semaphore";
import { renderStepTemplates } from "./templating";
import { browserTransportPlugin, type BrowserTransportClient } from "./transport-client";
import { assessRegex } from "./worker/regex-guard";
import { secretNamesIn } from "./worker/interpolate";

/**
 * The browser flow collector: runs the check's steps in a browser and exposes
 * what happened as metrics.
 *
 * Failing is reserved for "the probe could not complete" (the browser could not
 * start, the page could not be loaded, the run ran out of time). A step that
 * does not find its element, a failed check and a script that throws are
 * RESULTS: they are reported as `passed`, `failedStep` and `failureClass` and
 * graded by rules (the default rule is `passed is true`).
 */

// ============================================================================
// CONFIGURATION
// ============================================================================

const flowConfigSchema = browserStepsConfigSchema.extend({
  secretEnv: withConfigMeta({
    schema: maxEntries({ schema: secretEnvMappingSchema }),
    meta: { "x-secret-env": true },
  })
    .optional()
    .describe(
      'Secrets the steps use, e.g. { "PASSWORD": "${{ secrets.login_password }}" }. A step reads one as ${{ env.PASSWORD }}; every ${{ env.NAME }} a step references must be listed. Their values are hidden in results, captures and screenshots.',
    )
    .meta({ title: "Secrets used by the steps" }),
  upToStep: z
    .string()
    .max(48)
    .optional()
    .describe(
      "Test now only: stop after this step. Together with snapshot it returns the final screenshot and the page elements, so the editor can turn a click on the screenshot into a locator. Leave empty in a saved check.",
    )
    .meta({ title: "Run up to step" }),
  snapshot: z
    .boolean()
    .optional()
    .describe(
      "Test now only: return a list of the visible elements (role, name, label, test id, text, box) with the final screenshot. Leave off in a saved check.",
    )
    .meta({ title: "Capture elements" }),
});

export type BrowserFlowConfig = z.infer<typeof flowConfigSchema>;

/** The `${{ env.NAME }}` names the steps reference. */
export function envNamesUsedBy({ steps }: { steps: readonly BrowserStep[] }): string[] {
  return [...new Set(secretNamesIn({ text: JSON.stringify(steps) }))];
}

// ============================================================================
// RESULT
// ============================================================================

const flowResultSchema = healthResultSchema({
  passed: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Flow passed",
    "x-chart-true-label": "passing",
    "x-chart-false-label": "failing",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-priority": 5,
    "x-chart-good-direction": "up",
  }),
  totalMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Total time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 500,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  stepsPassed: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Steps passed",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  stepsTotal: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Steps",
    "x-chart-priority": 25,
    "x-anomaly-enabled": false,
  }),
  failedStep: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Failed step",
    "x-anomaly-enabled": false,
  }).optional(),
  failureClass: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Kind of failure",
    "x-anomaly-enabled": false,
  }).optional(),
  failureMessage: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Failure",
    "x-anomaly-enabled": false,
  }).optional(),
  retriesUsed: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Retries used",
    "x-chart-priority": 60,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  locatorFallbacksUsed: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Locator fallbacks used",
    "x-chart-priority": 61,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  consoleErrors: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Console errors",
    "x-chart-priority": 70,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  failedRequests: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Failed requests",
    "x-chart-priority": 71,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
  blockedRequests: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Blocked requests",
    "x-chart-priority": 72,
    "x-anomaly-enabled": false,
  }),
  lcpMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Largest contentful paint",
    "x-chart-unit": "ms",
    "x-chart-priority": 30,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 300,
    "x-anomaly-min-relative-delta": 0.4,
  }).optional(),
  cls: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Cumulative layout shift",
    "x-chart-priority": 31,
    "x-anomaly-enabled": false,
  }).optional(),
  ttfbMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Time to first byte",
    "x-chart-unit": "ms",
    "x-chart-priority": 32,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 100,
    "x-anomaly-min-relative-delta": 0.5,
  }).optional(),
  lastStatusCode: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Last page status",
    "x-anomaly-enabled": false,
  }).optional(),
  finalUrl: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Final URL",
    "x-anomaly-enabled": false,
  }).optional(),
  finalTitle: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Final page title",
    "x-anomaly-enabled": false,
  }).optional(),
  queuedMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Waited for a browser slot",
    "x-chart-unit": "ms",
    "x-chart-priority": 80,
    "x-anomaly-enabled": false,
  }),
  /** Per-step results as JSON, for rules and the runs viewer. Never stored on the run. */
  stepTrace: healthResultJSONPath({
    "x-chart-label": "Step results",
    "x-ephemeral": true,
  }).optional(),
  /** Per-step screenshots (JSON array of images). Captured, never stored on the run. */
  screenshots: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Screenshots",
    "x-ephemeral": true,
    "x-anomaly-enabled": false,
    "x-capture-images": true,
  }).optional(),
  /** Test now: the visible page elements for the click-to-locator picker. */
  snapshot: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Page elements",
    "x-ephemeral": true,
    "x-anomaly-enabled": false,
  }).optional(),
});

export type BrowserFlowResult = z.infer<typeof flowResultSchema>;

export const browserFlowResultContract = defineCollectorResult({
  schema: flowResultSchema,
  assertable: {
    passed: { label: "Flow passed", symptom: "did not pass", kind: "boolean" },
    totalMs: { label: "Total time", symptom: "took too long", kind: "duration", unit: "ms" },
    stepsPassed: { label: "Steps passed", symptom: "passed too few steps", kind: "number" },
    stepsTotal: { label: "Steps", symptom: "ran an unexpected number of steps", kind: "number" },
    failedStep: { label: "Failed step", symptom: "failed at a step", kind: "string" },
    failureClass: {
      label: "Kind of failure",
      symptom: "failed in an unexpected way",
      kind: "enum",
      enumLabels: {
        locator_not_found: "Element not found",
        assertion: "Check failed",
        navigation_timeout: "Page did not load in time",
        script_error: "Script error",
        transport: "Browser could not run it",
      },
    },
    retriesUsed: { label: "Retries used", symptom: "needed retries", kind: "number" },
    locatorFallbacksUsed: { label: "Locator fallbacks used", symptom: "needed locator fallbacks", kind: "number" },
    consoleErrors: { label: "Console errors", symptom: "logged console errors", kind: "number" },
    failedRequests: { label: "Failed requests", symptom: "had failed requests", kind: "number" },
    blockedRequests: { label: "Blocked requests", symptom: "had blocked requests", kind: "number" },
    lcpMs: { label: "Largest contentful paint", symptom: "loaded its main content too slowly", kind: "duration", unit: "ms" },
    cls: { label: "Cumulative layout shift", symptom: "had unstable page layout", kind: "number" },
    ttfbMs: { label: "Time to first byte", symptom: "took too long to send the first byte", kind: "duration", unit: "ms" },
    lastStatusCode: { label: "Last page status", symptom: "ended on an unexpected page status", kind: "number" },
    finalUrl: { label: "Final URL", symptom: "ended on an unexpected page", kind: "string" },
    finalTitle: { label: "Final page title", symptom: "ended on a page with an unexpected title", kind: "string" },
    stepTrace: { label: "Step results", symptom: "had unexpected step results", kind: "json" },
  },
  defaults: [{ field: "passed", operator: "isTrue" }],
});

const flowAggregatedFields = {
  avgTotalMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg total time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 500,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
  avgLcpMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg largest contentful paint",
    "x-chart-unit": "ms",
    "x-chart-priority": 30,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 300,
    "x-anomaly-min-relative-delta": 0.4,
  }),
};

export type BrowserFlowAggregatedResult = InferAggregatedResult<
  typeof flowAggregatedFields
>;

// ============================================================================
// MAPPING A RUN TO A RESULT
// ============================================================================

/** Upper bound of the stored per-step JSON (the capture cap is 64 KiB). */
const MAX_TRACE_BYTES = 60_000;
const MAX_SNAPSHOT_BYTES = 60_000;

interface TraceEntry {
  id: string;
  label: string;
  type: string;
  status: StepResult["status"];
  durationMs: number;
  attempts: number;
  failureClass?: string;
  message?: string;
  matchCount?: number;
  box?: StepResult["box"];
  locatorUsed?: number;
  suggestions?: StepResult["suggestions"];
  variables?: Record<string, string>;
  console?: string[];
}

/** The step list of the run as the viewer and JSONPath rules read it. */
export function buildStepTrace({
  results,
  steps,
}: {
  results: readonly StepResult[];
  steps: readonly BrowserStep[];
}): TraceEntry[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  return results.map((result) => {
    const step = byId.get(result.id);
    return {
      id: result.id,
      label: step ? stepLabel({ step }) : unknownName({ thing: "step" }),
      type: result.type,
      status: result.status,
      durationMs: result.durationMs,
      attempts: result.attempts,
      ...(result.failureClass ? { failureClass: result.failureClass } : {}),
      ...(result.message ? { message: result.message } : {}),
      ...(result.matchCount === undefined ? {} : { matchCount: result.matchCount }),
      ...(result.box ? { box: result.box } : {}),
      ...(result.locatorUsed === undefined ? {} : { locatorUsed: result.locatorUsed }),
      ...(result.suggestions ? { suggestions: result.suggestions } : {}),
      ...(result.variables ? { variables: result.variables } : {}),
      ...(result.console ? { console: result.console } : {}),
    };
  });
}

/** Keep a JSON array within a byte budget by dropping entries from the end. */
function fitJson({
  items,
  maxBytes,
}: {
  items: unknown[];
  maxBytes: number;
}): string {
  let kept = items;
  let text = JSON.stringify(kept);
  while (text.length > maxBytes && kept.length > 1) {
    kept = kept.slice(0, Math.max(1, Math.floor(kept.length * 0.8)));
    text = JSON.stringify(kept);
  }
  return text;
}

/**
 * The screenshots as the capture reads them, one entry PER STEP that was meant
 * to have one, in flow order: a picture (label, type, bytes, size) or, when the
 * worker could not keep it, an omission with the reason - so the run viewer
 * shows a placeholder tile instead of a silently shorter strip.
 */
export function screenshotsToCapture({
  screenshots,
  results,
  steps,
}: {
  screenshots: readonly Screenshot[];
  results: readonly StepResult[];
  steps: readonly BrowserStep[];
}): string {
  const byId = new Map(steps.map((step, index) => [step.id, { step, index }]));
  const labelOf = ({ stepId }: { stepId: string }): string => {
    const entry = byId.get(stepId);
    return entry ? `${entry.index + 1}. ${stepLabel({ step: entry.step })}`.slice(0, 200) : stepId;
  };
  const entries: Array<Record<string, unknown>> = [];
  const placed = new Set<number>();
  for (const result of results) {
    const shot = result.screenshot === undefined ? undefined : screenshots[result.screenshot];
    if (shot !== undefined && result.screenshot !== undefined) {
      placed.add(result.screenshot);
      entries.push(pictureEntry({ shot, label: labelOf({ stepId: shot.stepId }) }));
    } else if (result.screenshotOmitted !== undefined) {
      entries.push({ label: labelOf({ stepId: result.id }), omitted: result.screenshotOmitted });
    }
  }
  // A picture no step result points at still belongs in the strip.
  for (const [index, shot] of screenshots.entries()) {
    if (!placed.has(index)) entries.push(pictureEntry({ shot, label: labelOf({ stepId: shot.stepId }) }));
  }
  return JSON.stringify(entries);
}

function pictureEntry({ shot, label }: { shot: Screenshot; label: string }): Record<string, unknown> {
  return {
    label,
    mimeType: shot.mimeType,
    base64: shot.base64,
    width: shot.width,
    height: shot.height,
  };
}

function snapshotToJson({ snapshot }: { snapshot: Snapshot }): string {
  const trimmed = { ...snapshot };
  let elements = trimmed.elements;
  let text = JSON.stringify({ ...trimmed, elements });
  while (text.length > MAX_SNAPSHOT_BYTES && elements.length > 1) {
    elements = elements.slice(0, Math.floor(elements.length * 0.8));
    text = JSON.stringify({
      ...trimmed,
      elements,
      dropped: snapshot.dropped + (snapshot.elements.length - elements.length),
    });
  }
  return text;
}

/** The collector result of a finished run (every text masked). */
export function resultFromRun({
  final,
  steps,
  retriesUsed,
  queuedMs,
  durationMs,
  mask,
}: {
  final: FinalEvent;
  steps: readonly BrowserStep[];
  retriesUsed: number;
  queuedMs: number;
  durationMs: number;
  mask: (text: string) => string;
}): BrowserFlowResult {
  const stepsPassed = final.steps.filter((step) => step.status === "passed").length;
  const trace = buildStepTrace({ results: final.steps, steps });
  return {
    passed: final.passed,
    totalMs: durationMs,
    stepsPassed,
    stepsTotal: steps.length,
    ...(final.failedStepId ? { failedStep: final.failedStepId } : {}),
    ...(final.failureClass ? { failureClass: final.failureClass } : {}),
    ...(final.message && !final.passed ? { failureMessage: mask(final.message) } : {}),
    retriesUsed,
    locatorFallbacksUsed: final.locatorFallbacksUsed,
    consoleErrors: final.consoleErrors,
    failedRequests: final.failedRequests,
    blockedRequests: final.blockedRequests,
    ...(final.vitals.lcpMs === undefined ? {} : { lcpMs: final.vitals.lcpMs }),
    ...(final.vitals.cls === undefined ? {} : { cls: final.vitals.cls }),
    ...(final.vitals.ttfbMs === undefined ? {} : { ttfbMs: final.vitals.ttfbMs }),
    ...(final.lastStatusCode === undefined ? {} : { lastStatusCode: final.lastStatusCode }),
    ...(final.finalUrl ? { finalUrl: mask(final.finalUrl) } : {}),
    ...(final.finalTitle ? { finalTitle: mask(final.finalTitle) } : {}),
    queuedMs,
    stepTrace: mask(fitJson({ items: trace, maxBytes: MAX_TRACE_BYTES })),
    ...(final.screenshots.length > 0 || final.steps.some((step) => step.screenshotOmitted !== undefined)
      ? {
          screenshots: screenshotsToCapture({
            screenshots: final.screenshots,
            results: final.steps,
            steps,
          }),
        }
      : {}),
    ...(final.snapshot ? { snapshot: mask(snapshotToJson({ snapshot: final.snapshot })) } : {}),
  };
}

/** A result for a run that never started (nothing was measured). */
function emptyResult({
  steps,
  message,
  durationMs,
  queuedMs = 0,
}: {
  steps: readonly BrowserStep[];
  message: string;
  durationMs: number;
  queuedMs?: number;
}): BrowserFlowResult {
  return {
    passed: false,
    totalMs: durationMs,
    stepsPassed: 0,
    stepsTotal: steps.length,
    failureClass: "transport",
    failureMessage: message,
    retriesUsed: 0,
    locatorFallbacksUsed: 0,
    consoleErrors: 0,
    failedRequests: 0,
    blockedRequests: 0,
    queuedMs,
  };
}

// ============================================================================
// COLLECTOR
// ============================================================================

export class BrowserFlowCollector implements CollectorStrategy<
  BrowserTransportClient,
  BrowserFlowConfig,
  BrowserFlowResult,
  typeof flowAggregatedFields
> {
  id = "flow";
  label = "Browser flow";
  instanceNoun = { singular: "flow", plural: "flows" };
  description =
    "Run the steps in a real browser and check the page, with a screenshot of every step";
  supportedPlugins = [browserTransportPlugin];
  allowMultiple = false;

  config = new Versioned({ version: 1, schema: flowConfigSchema });
  result = new Versioned({ version: 1, schema: flowResultSchema });
  resultContract = browserFlowResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: flowAggregatedFields,
  });

  /**
   * Problems only a look at the whole config finds: a secret a step uses that
   * is not declared, a script or pattern that cannot run safely, and a
   * test-only field in a saved check.
   */
  async validateConfig({
    config,
  }: {
    config: BrowserFlowConfig;
    strategyConfig: Record<string, unknown>;
  }): Promise<CollectorConfigIssue[]> {
    const issues: CollectorConfigIssue[] = [];
    for (const [index, step] of config.steps.entries()) {
      for (const name of secretNamesIn({ text: JSON.stringify(step) })) {
        if (!(name in (config.secretEnv ?? {}))) {
          issues.push({
            path: ["secretEnv"],
            message: `Step "${step.id}" uses \${{ env.${name} }}, but ${name} is not listed under secrets used by the steps. Add ${name}: "\${{ secrets.<your secret> }}".`,
          });
        }
      }
      if (step.type === "check" && typeof step.expected === "object") {
        const verdict = assessRegex({
          source: step.expected.regex,
          flags: step.expected.flags,
        });
        if (!verdict.safe) {
          issues.push({
            path: ["steps", index, "expected"],
            message: `Step "${step.id}": ${verdict.reason}`,
          });
        }
      }
    }
    return issues;
  }

  async execute({
    config,
    client,
    runContext,
    secretEnv,
  }: {
    config: BrowserFlowConfig;
    client: BrowserTransportClient;
    pluginId: string;
    runContext?: CollectorRunContext;
    secretEnv?: Record<string, string>;
  }): Promise<CollectorResult<BrowserFlowResult>> {
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const steps = renderStepTemplates({ steps: config.steps, runContext });

    // The delivered secrets by env name: what a step reads as ${{ env.NAME }}.
    const secrets: Record<string, string> = { ...secretEnv };
    const secretValues = Object.values(secrets);
    const mask = (text: string) => maskSecrets({ text, values: secretValues });

    for (const name of secretNamesIn({ text: JSON.stringify(steps) })) {
      if (secrets[name] === undefined) {
        const message = `Configuration: a step uses \${{ env.${name} }}, but ${name} was not delivered. List it under secrets used by the steps and make sure the secret exists.`;
        return { result: emptyResult({ steps, message, durationMs: elapsed() }), error: message };
      }
    }

    try {
      const outcome = await client.exec({
        steps,
        secrets,
        ...(config.upToStep === undefined ? {} : { upToStep: config.upToStep }),
        ...(config.snapshot === true ? { snapshot: true } : {}),
      });
      const result = resultFromRun({
        final: outcome.final,
        steps,
        retriesUsed: outcome.retriesUsed,
        queuedMs: outcome.queuedMs,
        durationMs: outcome.durationMs,
        mask,
      });
      return {
        result,
        // Only a run the browser could not complete is a transport failure; a
        // missing element or a failed check is a result for the rules.
        ...(outcome.final.transportFailure
          ? {
              error: {
                message: mask(outcome.final.message ?? "The browser could not run the flow."),
                kind: outcome.final.failureClass === "navigation_timeout" ? "timeout" : "protocol",
                retryable: true,
              },
            }
          : {}),
      };
    } catch (error) {
      const message = mask(extractErrorMessage(error));
      const unavailable = error instanceof BrowserUnavailableError;
      const capacity = error instanceof BrowserCapacityError;
      return {
        result: emptyResult({
          steps,
          message,
          durationMs: elapsed(),
          queuedMs: capacity ? error.waitedMs : 0,
        }),
        error: {
          message,
          kind: unavailable ? "config" : capacity ? "aborted" : "spawn",
          retryable: !unavailable,
        },
      };
    }
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: BrowserFlowAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<BrowserFlowResult>;
  }): BrowserFlowAggregatedResult {
    const metadata = run.metadata;
    return {
      avgTotalMs: mergeAverage({ existing: existing?.avgTotalMs, value: metadata?.totalMs }),
      successRate: mergeRate({ existing: existing?.successRate, success: metadata?.passed }),
      avgLcpMs: mergeAverage({ existing: existing?.avgLcpMs, value: metadata?.lcpMs }),
    };
  }
}



export {FAILURE_CLASSES} from "./protocol";