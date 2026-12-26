/**
 * The flow collector's `trace` result field (a masked, size-capped JSON text
 * of every step that ran) read back into what the editor shows: a badge per
 * step, extracted values for the variables panel, and the sample values the
 * rule editor evaluates assertions against. See `trace.logic.test.ts`.
 */
import { z } from "zod";
import type { StepRunStatus, StepVariableValues } from "@checkstack/ui";
import type { RequestStep } from "@checkstack/healthcheck-http-common";

const stringRecord = z.record(z.string(), z.string());

const traceStepSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  status: z.enum(["passed", "failed", "skipped"]),
  failure: z.string().optional(),
  delayMs: z.number().optional(),
  request: z
    .object({
      method: z.string(),
      url: z.string(),
      headers: stringRecord.default({}),
      body: z.string().optional(),
    })
    .optional(),
  response: z
    .object({
      statusCode: z.number(),
      statusText: z.string().default(""),
      headers: stringRecord.default({}),
      body: z.string().default(""),
      bodyBytes: z.number().default(0),
      redirects: z
        .array(z.object({ status: z.number(), url: z.string() }))
        .optional(),
    })
    .optional(),
  responseTimeMs: z.number().optional(),
  extracted: z.record(z.string(), z.string()).optional(),
});

export type TraceStep = z.infer<typeof traceStepSchema>;

const traceSchema = z.object({ steps: z.array(traceStepSchema) });

/** The trace of a test result's values, or `undefined` when there is none (or it cannot be read). */
export function parseTrace({
  values,
}: {
  values: Record<string, unknown> | undefined;
}): TraceStep[] | undefined {
  const raw = values?.trace;
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  const parsed = traceSchema.safeParse(data);
  return parsed.success ? parsed.data.steps : undefined;
}

/** What one card shows of its step's last run. */
export interface StepRunState {
  status: StepRunStatus;
  durationMs?: number;
  variableCount?: number;
  trace?: TraceStep;
}

/**
 * The run state of every step, by step id. A step the trace does not hold
 * (never run, or cut by "Run up to this step") is `notRun`. While a test is
 * running every state is `running`.
 */
export function stepRunStates({
  steps,
  trace,
  running,
}: {
  steps: readonly RequestStep[];
  trace: readonly TraceStep[] | undefined;
  running: boolean;
}): Map<string, StepRunState> {
  const states = new Map<string, StepRunState>();
  for (const step of steps) {
    if (running) {
      states.set(step.id, { status: "running" });
      continue;
    }
    const found = trace?.find((candidate) => candidate.id === step.id);
    if (!found) {
      states.set(step.id, { status: "notRun" });
      continue;
    }
    states.set(step.id, {
      status: found.status,
      ...(found.responseTimeMs === undefined ? {} : { durationMs: found.responseTimeMs }),
      ...(found.extracted ? { variableCount: Object.keys(found.extracted).length } : {}),
      trace: found,
    });
  }
  return states;
}

/** Extracted values of the last run, keyed by step id then variable (sensitive ones are already masked). */
export function traceVariableValues({
  trace,
}: {
  trace: readonly TraceStep[] | undefined;
}): StepVariableValues {
  const values: Record<string, Record<string, unknown>> = {};
  for (const step of trace ?? []) {
    if (step.extracted) values[step.id] = { ...step.extracted };
  }
  return values;
}

/**
 * The step's response as the rule editor's sample: the same fields a step
 * assertion reads (`statusCode`, `responseTimeMs`, `ok`, `bodyLength`, `body`,
 * `headers`), so a rule shows whether it would pass against the last run.
 */
export function ruleSampleForStep({
  step,
}: {
  step: TraceStep | undefined;
}): Record<string, unknown> | undefined {
  const response = step?.response;
  if (!step || !response) return undefined;
  return {
    statusCode: response.statusCode,
    responseTimeMs: step.responseTimeMs,
    ok: response.statusCode >= 200 && response.statusCode < 400,
    bodyLength: response.bodyBytes,
    body: response.body,
    headers: response.headers,
  };
}

/** The line about the whole run, and whether it is a failure. */
export interface FlowOutcome {
  status: "passed" | "failed";
  text: string;
}

/** The whole run in one sentence ("Stopped at Who am I: status code should be 200, but was 401."). */
export function describeFlowOutcome({
  values,
  trace,
  steps,
}: {
  values: Record<string, unknown> | undefined;
  trace: readonly TraceStep[] | undefined;
  steps: readonly RequestStep[];
}): FlowOutcome | undefined {
  if (!values) return undefined;
  const failedStep = typeof values.failedStep === "string" ? values.failedStep : undefined;
  if (failedStep !== undefined) {
    const traced = trace?.find((step) => step.id === failedStep);
    const name = traced?.name ?? steps.find((step) => step.id === failedStep)?.name ?? failedStep;
    const reason = traced?.failure ?? (typeof values.failureReason === "string" ? values.failureReason : undefined);
    return {
      status: "failed",
      text: reason ? `Stopped at ${name}: ${reason.replace(/\.$/, "")}.` : `Stopped at ${name}.`,
    };
  }
  const passed = values.stepsPassed;
  const total = values.stepsTotal;
  if (typeof passed === "number" && typeof total === "number") {
    return {
      status: passed === total ? "passed" : "failed",
      text: `${passed} of ${total} step${total === 1 ? "" : "s"} passed.`,
    };
  }
  return undefined;
}
