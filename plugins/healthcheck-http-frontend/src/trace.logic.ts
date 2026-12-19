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

/** A line about the whole run ("Stopped at step Log in: ..."), from the flow's own result fields. */
export function describeFlowOutcome({
  values,
}: {
  values: Record<string, unknown> | undefined;
}): string | undefined {
  if (!values) return undefined;
  const failedStep = typeof values.failedStep === "string" ? values.failedStep : undefined;
  const reason = typeof values.failureReason === "string" ? values.failureReason : undefined;
  if (failedStep) {
    return reason ? `Stopped at ${failedStep}: ${reason}` : `Stopped at ${failedStep}.`;
  }
  const passed = values.stepsPassed;
  const total = values.stepsTotal;
  if (typeof passed === "number" && typeof total === "number") {
    return `${passed} of ${total} step${total === 1 ? "" : "s"} passed.`;
  }
  return undefined;
}
