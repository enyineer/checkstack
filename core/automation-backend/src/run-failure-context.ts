import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  isMessageRef,
  toStoredText,
  type StoredText,
  type Text,
} from "@checkstack/common";
import { automationProblemMessages } from "@checkstack/automation-common";
import * as schema from "./schema";

/** The step that failed, named the way the editor names it. */
export interface FailedStep {
  /** Position in the action tree (`actions[2]`): stable for the same step. */
  path: string;
  /** The action's display name ("Send message"); null for a built-in step (a script, a wait, ...). */
  label: StoredText | null;
}

/** What a failed run adds to its story. */
export interface RunFailureContext {
  failedStep: FailedStep | null;
  /** Newest-first failed runs in a row, ignoring cancelled and skipped runs. */
  consecutiveFailures: number;
}

/** Newest runs inspected for the streak. */
const STREAK_WINDOW = 25;

const FINISHED_STATUSES = ["success", "failed"];

/** A registered action's display name as stored text (keeps its translation key when it has one). */
export function actionLabelAsStoredText({ label }: { label: Text | undefined }): StoredText | null {
  if (label === undefined) return null;
  if (isMessageRef(label)) return toStoredText({ ref: label });
  if (label === "") return null;
  return toStoredText({ ref: automationProblemMessages.stepName, params: { name: label } });
}

/**
 * Load the failed step and the failure streak of a finished, failed run.
 * `actionLabelOf` maps a qualified action id to its registered display name
 * (undefined: not registered any more).
 */
export async function loadRunFailureContext({
  db,
  automationId,
  runId,
  actionLabelOf,
}: {
  db: SafeDatabase<typeof schema>;
  automationId: string;
  runId: string;
  actionLabelOf: (qualifiedActionId: string) => Text | undefined;
}): Promise<RunFailureContext> {
  const [step] = await db
    .select({
      actionPath: schema.automationRunSteps.actionPath,
      providerActionId: schema.automationRunSteps.providerActionId,
    })
    .from(schema.automationRunSteps)
    .where(
      and(
        eq(schema.automationRunSteps.runId, runId),
        eq(schema.automationRunSteps.status, "failed"),
      ),
    )
    .orderBy(asc(schema.automationRunSteps.startedAt))
    .limit(1);

  const recent = await db
    .select({ status: schema.automationRuns.status })
    .from(schema.automationRuns)
    .where(
      and(
        eq(schema.automationRuns.automationId, automationId),
        inArray(schema.automationRuns.status, FINISHED_STATUSES),
      ),
    )
    .orderBy(desc(schema.automationRuns.startedAt))
    .limit(STREAK_WINDOW);
  let consecutiveFailures = 0;
  for (const row of recent) {
    if (row.status !== "failed") break;
    consecutiveFailures += 1;
  }

  return {
    failedStep: step
      ? {
          path: step.actionPath,
          label: actionLabelAsStoredText({
            label: step.providerActionId ? actionLabelOf(step.providerActionId) : undefined,
          }),
        }
      : null,
    consecutiveFailures: Math.max(consecutiveFailures, 1),
  };
}
