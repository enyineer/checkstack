/**
 * Picks where the editor's example values come from: the run the author chose
 * ("debug from a past run"), the automation's latest run, or the trigger's
 * schema example when there is no usable run.
 *
 * Pure over already-fetched rows so the choice (and the redaction it inherits
 * from `exampleScopeFromRun`) is unit-testable without a database. The caller
 * fetches the run filtered by the AUTHORIZED automation id, so a run id of
 * another automation arrives here as "no run" and falls back to the schema
 * example: only the automation's own runs are ever usable.
 */
import {
  normaliseRunSubject,
  type ExampleScopeResult,
  type RunSubject,
} from "@checkstack/automation-common";
import {
  exampleScopeFromRun,
  exampleScopeFromSample,
} from "./explain/example-scope";
import {
  buildReplayArtifacts,
  type ReplayArtifactRow,
} from "./script-test-replay";

export interface ExampleScopeRunRow {
  id: string;
  triggerEventId: string;
  triggerPayload: Record<string, unknown>;
  startedAt: Date;
  status: string;
  /** The run's subject; null for runs from before subjects existed. */
  subject?: RunSubject | null;
}

export function resolveExampleScope({
  requestedRunId,
  run,
  artifactRows,
  sample,
}: {
  /** The run the caller asked for, or undefined for "the latest run". */
  requestedRunId: string | undefined;
  /** The fetched run (the requested one, else the latest), if any. */
  run: ExampleScopeRunRow | undefined;
  /** The run's artifacts in chronological order. */
  artifactRows: ReplayArtifactRow[];
  /**
   * The schema example to fall back to: the trigger event and, when that
   * trigger is registered, a payload built from its schema.
   */
  sample: { event: string | undefined; payload: Record<string, unknown> | undefined };
}): ExampleScopeResult {
  if (run) {
    const fromRun = exampleScopeFromRun({
      event: run.triggerEventId,
      payload: run.triggerPayload,
      artifacts: buildReplayArtifacts(artifactRows),
      runAt: run.startedAt,
    });
    return {
      ...fromRun,
      source: requestedRunId ? "run" : "last-run",
      runId: run.id,
      runStatus: run.status,
      ...(run.subject ? { subject: normaliseRunSubject(run.subject) } : {}),
    };
  }
  const fallback: ExampleScopeResult =
    sample.event && sample.payload
      ? exampleScopeFromSample({ event: sample.event, payload: sample.payload })
      : {
          source: "none",
          trigger: { event: sample.event ?? "", payload: {} },
          artifacts: {},
        };
  return requestedRunId ? { ...fallback, missingRunId: requestedRunId } : fallback;
}
