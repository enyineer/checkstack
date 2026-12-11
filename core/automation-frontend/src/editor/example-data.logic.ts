import { formatDateTime } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import {
  automationRoutes,
  sampleEventPayload,
  type ExampleScopeResult,
  type TriggerInfo,
} from "@checkstack/automation-common";

/**
 * The editor-level choice of example data shared by every test tool (trigger
 * filter test, "Test this step", script test panel, fx picker and `{{`
 * completion examples): the automation's latest run, one past run picked by
 * the author ("debug from a past run"), or an example built from the
 * trigger's schema.
 */
export type ExampleDataChoice =
  | { kind: "latest" }
  | { kind: "run"; runId: string }
  | { kind: "schema" };

/** Query parameter on the editor route that preselects a run. */
export const EXAMPLE_RUN_PARAM = "exampleRun";

const LATEST_KEY = "latest";
const SCHEMA_KEY = "schema";
const RUN_PREFIX = "run:";

/**
 * Editor URL with a run preselected as example data ("Debug in editor" on a
 * run page).
 */
export function debugInEditorHref({
  automationId,
  runId,
}: {
  automationId: string;
  runId: string;
}): string {
  const query = new URLSearchParams({ [EXAMPLE_RUN_PARAM]: runId });
  return `${resolveRoute(automationRoutes.routes.edit, { automationId })}?${query.toString()}`;
}

/** `?exampleRun=schema` selects the schema example (run ids are UUIDs). */
const SCHEMA_PARAM_VALUE = "schema";

/** Initial choice from the `?exampleRun=<runId>` query param. */
export function choiceFromParam({
  value,
}: {
  value: string | null | undefined;
}): ExampleDataChoice {
  const runId = value?.trim();
  if (runId === SCHEMA_PARAM_VALUE) return { kind: "schema" };
  return runId ? { kind: "run", runId } : { kind: "latest" };
}

/**
 * The editor's search params with `exampleRun` set for the choice: the run id,
 * `schema`, or removed for the latest run (the default). Other params stay.
 */
export function withExampleRunParam({
  params,
  choice,
}: {
  params: URLSearchParams;
  choice: ExampleDataChoice;
}): URLSearchParams {
  const next = new URLSearchParams(params);
  switch (choice.kind) {
    case "latest": {
      next.delete(EXAMPLE_RUN_PARAM);
      break;
    }
    case "schema": {
      next.set(EXAMPLE_RUN_PARAM, SCHEMA_PARAM_VALUE);
      break;
    }
    case "run": {
      next.set(EXAMPLE_RUN_PARAM, choice.runId);
      break;
    }
  }
  return next;
}

/** Stable string for a choice (Select value, seed key). */
export function choiceKey({ choice }: { choice: ExampleDataChoice }): string {
  switch (choice.kind) {
    case "latest": {
      return LATEST_KEY;
    }
    case "schema": {
      return SCHEMA_KEY;
    }
    case "run": {
      return `${RUN_PREFIX}${choice.runId}`;
    }
  }
}

/** Inverse of {@link choiceKey}; unknown keys mean "latest run". */
export function choiceFromKey({ key }: { key: string }): ExampleDataChoice {
  if (key === SCHEMA_KEY) return { kind: "schema" };
  if (key.startsWith(RUN_PREFIX) && key.length > RUN_PREFIX.length) {
    return { kind: "run", runId: key.slice(RUN_PREFIX.length) };
  }
  return { kind: "latest" };
}

/**
 * Input for `getExampleScope`, or `undefined` when nothing must be fetched
 * (an unsaved automation, or the schema example which is built client-side).
 */
export function exampleScopeQueryInput({
  automationId,
  choice,
}: {
  automationId: string | undefined;
  choice: ExampleDataChoice;
}): { automationId: string; runId?: string } | undefined {
  if (!automationId || choice.kind === "schema") return undefined;
  return choice.kind === "run"
    ? { automationId, runId: choice.runId }
    : { automationId };
}

/** "10/12/2026, 14:02:11 - failed" */
export function runOptionLabel({
  startedAt,
  status,
}: {
  startedAt: Date | string;
  status: string;
}): string {
  return `${formatDateTime(startedAt)} - ${status}`;
}

export interface RunOption {
  key: string;
  label: string;
}

/**
 * The run entries of the example-data picker: the recent runs, plus the
 * picked run when it is older than the listed ones (opened from a run page).
 */
export function buildRunOptions({
  runs,
  choice,
  result,
}: {
  runs: ReadonlyArray<{ id: string; startedAt: Date | string; status: string }>;
  choice: ExampleDataChoice;
  result: ExampleScopeResult | undefined;
}): RunOption[] {
  const options = runs.map((run) => ({
    key: choiceKey({ choice: { kind: "run", runId: run.id } }),
    label: runOptionLabel(run),
  }));
  if (choice.kind !== "run" || runs.some((run) => run.id === choice.runId)) {
    return options;
  }
  const label =
    result?.runId === choice.runId && result.runAt
      ? runOptionLabel({
          startedAt: result.runAt,
          status: result.runStatus ?? "run",
        })
      : `Run ${choice.runId.slice(0, 8)}`;
  return [{ key: choiceKey({ choice }), label }, ...options];
}

export type ExampleSourceTone = "info" | "warning";

/** What the example data currently is, in plain words, plus any warning. */
export function describeExampleSource({
  choice,
  result,
  loading,
}: {
  choice: ExampleDataChoice;
  result: ExampleScopeResult | undefined;
  loading: boolean;
}): { text: string; tone: ExampleSourceTone } {
  if (choice.kind === "schema") {
    return {
      text: "Values are built from each trigger's schema. They are not real data.",
      tone: "info",
    };
  }
  if (loading || !result) {
    return { text: "Loading example data...", tone: "info" };
  }
  if (result.missingRunId) {
    return {
      text: "The run you picked is no longer stored, so its data cannot be used. The test tools use an example built from the trigger's schema instead.",
      tone: "warning",
    };
  }
  if ((result.source === "run" || result.source === "last-run") && result.runAt) {
    const when = formatDateTime(result.runAt);
    const status = result.runStatus ? `, ${result.runStatus}` : "";
    const which = result.source === "run" ? "the run" : "the latest run";
    return {
      text: `Values come from ${which} at ${when}${status}. Fields that look like secrets are hidden.`,
      tone: "info",
    };
  }
  return {
    text: "This automation has not run yet, so values are built from the trigger's schema. They are not real data.",
    tone: "info",
  };
}

/**
 * The example scope the test tools use. A real run's (redacted) values when
 * the backend returned one, else an example built from the schemas of the
 * automation's triggers (also for the "Schema example" choice).
 */
export function effectiveExampleScope({
  result,
  events,
  triggers,
}: {
  result: ExampleScopeResult | undefined;
  events: readonly string[];
  triggers: readonly TriggerInfo[];
}): ExampleScopeResult | undefined {
  if (result && (result.source === "run" || result.source === "last-run")) {
    return result;
  }
  const payload: Record<string, unknown> = {};
  for (const event of new Set(events)) {
    const info = triggers.find((t) => t.qualifiedId === event);
    if (info) Object.assign(payload, sampleEventPayload(info.payloadSchema));
  }
  const event = result?.trigger.event || events[0];
  if (!event) return undefined;
  return { source: "sample", trigger: { event, payload }, artifacts: {} };
}

/**
 * Seed key for an editable test input: an author's edit is kept only while
 * the example data it was based on stays the same.
 */
export function exampleSeedKey({
  choice,
  scope,
}: {
  choice: ExampleDataChoice;
  scope: ExampleScopeResult | undefined;
}): string {
  return `${choiceKey({ choice })}|${scope?.source ?? "none"}|${scope?.runId ?? ""}`;
}

/** Sample context JSON for the script test panel. */
export function scriptSampleContextText({
  scope,
}: {
  scope: ExampleScopeResult;
}): string {
  return JSON.stringify(
    {
      trigger: { event: scope.trigger.event, payload: scope.trigger.payload },
      artifacts: scope.artifacts,
      var: {},
    },
    null,
    2,
  );
}

/** Plain note for a replayed run whose variables were already cleared. */
export const SCOPE_SNAPSHOT_CLEARED_NOTE =
  "This run has finished, so its variables and loop values are no longer stored: var is empty. The trigger data and step outputs are from the run.";
