/**
 * What a run says about its failed steps: how many, and in one sentence why.
 *
 * A run whose failing step is set to continue on error ends as `success`, so
 * the status alone would hide the failure. Every handler that answers a run
 * adds these fields; they are derived from the step rows (shared storage), so
 * every pod answers the same and older runs are covered too.
 */
import {
  CONDITION_GATE_MESSAGE,
  CONTAINER_STEP_KINDS,
  describeStepKind,
} from "@checkstack/automation-common";
import { countLabel } from "@checkstack/common";
import type { SafeDatabase } from "@checkstack/backend-api";
import { and, asc, eq, exists, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { suggestFix } from "./explain/fix-hints";

/** Most characters of a raw error quoted in a sentence. */
const ERROR_MAX = 200;

export interface FailedStep {
  actionPath: string;
  actionId: string | null;
  actionKind: string;
  providerActionId: string | null;
  errorMessage: string | null | undefined;
}

export interface RunProblem {
  failedSteps: number;
  problem?: string;
}

/** The name of a registered action, by its id. */
export type ActionName = (args: { kind: "action"; id: string }) => string;

/** A step's name for a reader: its action's name, else the name of its kind. */
export function stepName({
  step,
  displayName,
}: {
  step: Pick<FailedStep, "providerActionId" | "actionKind">;
  displayName: ActionName;
}): string {
  return step.providerActionId
    ? displayName({ kind: "action", id: step.providerActionId })
    : describeStepKind({ kind: step.actionKind });
}

/** The first line of a raw error, short enough for a list. */
export function shortError(error: string): string {
  const [line = ""] = error.trim().split("\n");
  return line.length > ERROR_MAX ? `${line.slice(0, ERROR_MAX - 1)}…` : line;
}

/** Why something failed: a plain reason when the error is a known one. */
export function plainReason(error: string | null | undefined): string {
  if (!error) return "It gave no reason.";
  return suggestFix({ error })?.reason ?? shortError(error);
}

export function describeRunProblem({
  run,
  failed,
  displayName,
}: {
  run: { status: string; errorMessage: string | null | undefined };
  /** The steps that really failed (`failedRunSteps`), oldest first. */
  failed: readonly FailedStep[];
  displayName: ActionName;
}): RunProblem {
  // The step that ended the run, not an earlier one it went on after.
  const cause =
    (run.status === "failed"
      ? failed.findLast((step) => step.errorMessage === run.errorMessage)
      : undefined) ?? failed[0];
  if (cause) {
    const more = failed.length - 1;
    return {
      failedSteps: failed.length,
      problem: `"${stepName({ step: cause, displayName })}" failed: ${plainReason(cause.errorMessage)}${
        more > 0 ? ` ${countLabel({ count: more, singular: "more step" })} failed.` : ""
      }`,
    };
  }
  return {
    failedSteps: 0,
    ...(run.status === "failed" ? { problem: plainReason(run.errorMessage) } : {}),
  };
}

const inner = alias(schema.automationRunSteps, "inner_step");

/** The SQL twin of `failedRunSteps` (automation-common), for one step row. */
function reallyFailed(): SQL {
  const step = schema.automationRunSteps;
  return sql`
    (${step.status} = 'failed'
        AND ${step.errorMessage} IS DISTINCT FROM ${CONDITION_GATE_MESSAGE}
        AND NOT (${inArray(step.actionKind, [...CONTAINER_STEP_KINDS])} AND EXISTS (
          SELECT 1 FROM ${step} AS "inner_step"
          WHERE ${inner.runId} = ${step.runId}
            AND starts_with(${inner.actionPath}, ${step.actionPath} || '.')
        )))
  `;
}

/** True for a run (row of `automation_runs`) in which a step really failed. */
export function hasFailedStep({ db }: { db: SafeDatabase<typeof schema> }): SQL {
  return exists(
    db
      .select({ one: sql`1` })
      .from(schema.automationRunSteps)
      .where(and(eq(schema.automationRunSteps.runId, schema.automationRuns.id), reallyFailed())),
  );
}

/** The problems of a page of runs, in ONE query over the partial index. */
export async function loadRunProblems({
  db,
  runs,
  displayName,
}: {
  db: SafeDatabase<typeof schema>;
  runs: ReadonlyArray<{ id: string; status: string; errorMessage: string | null }>;
  displayName: ActionName;
}): Promise<(runId: string) => RunProblem> {
  const step = schema.automationRunSteps;
  const rows =
    runs.length === 0
      ? []
      : await db
          .selectDistinctOn([step.runId, step.actionPath], {
            runId: step.runId,
            actionPath: step.actionPath,
            actionId: step.actionId,
            actionKind: step.actionKind,
            providerActionId: step.providerActionId,
            errorMessage: step.errorMessage,
            startedAt: step.startedAt,
          })
          .from(step)
          .where(and(inArray(step.runId, runs.map((run) => run.id)), reallyFailed()))
          .orderBy(step.runId, step.actionPath, asc(step.startedAt));
  const byRun = Map.groupBy(rows, (row) => row.runId);
  const problems = new Map(
    runs.map((run) => [
      run.id,
      describeRunProblem({
        run,
        failed: (byRun.get(run.id) ?? []).toSorted(
          (a, b) => a.startedAt.getTime() - b.startedAt.getTime(),
        ),
        displayName,
      }),
    ]),
  );
  return (runId) => problems.get(runId) ?? { failedSteps: 0 };
}
