import {
  CONDITION_GATE_MESSAGE,
  type AutomationRunStep,
} from "@checkstack/automation-common";
import { STATUS_WORD } from "@checkstack/common";

/**
 * Human labels for runs: what a run was ABOUT and where a step sits, so the
 * runs list and run page read "Jira Issue Lifecycle · OPS-1 · closed" and
 * "Step 1 › branch 3 › step 1" instead of event ids and `actions[0].choose[2]`.
 */

/**
 * Payload fields that name the thing a trigger is about, in priority order.
 * Triggers across plugins use these conventional names (a Jira issue key, an
 * incident / maintenance title, a system name).
 */
const SUBJECT_FIELDS = ["issueKey", "title", "systemName", "name"] as const;
/** Payload fields that say what happened to it (lifecycle phase, event kind). */
const PHASE_FIELDS = ["lifecycle", "event", "newStatus"] as const;

/** Health states in an event, in the words the pages use for them. */
const STATE_WORDS: ReadonlyMap<string, string> = new Map([
  ["healthy", STATUS_WORD.up],
  ["degraded", STATUS_WORD.degraded],
  ["unhealthy", STATUS_WORD.down],
]);

export function describeRunSubject({
  payload,
}: {
  payload: Record<string, unknown> | undefined;
}): string | undefined {
  const pick = (fields: ReadonlyArray<string>): string | undefined => {
    for (const field of fields) {
      const value = payload?.[field];
      if (typeof value === "string" && value.trim().length > 0) return value.trim();
    }
    return undefined;
  };
  const subject = pick(SUBJECT_FIELDS);
  const rawPhase = pick(PHASE_FIELDS);
  const phase = rawPhase === undefined ? undefined : (STATE_WORDS.get(rawPhase) ?? rawPhase);
  if (subject && phase) return `${subject} · ${phase}`;
  return subject ?? phase;
}

/**
 * `actions[0].choose[2].sequence[0]` -> "Step 1 › branch 3 › step 1".
 * Unknown shapes fall back to the raw path.
 */
export function describeStepPath(actionPath: string): string {
  // `(?<![a-z_])`: a name only starts at the start of its run. A start inside a
  // run fails exactly when the run's own start does, so this only skips the
  // quadratic retries.
  const segments = [
    ...actionPath.matchAll(/(?<![a-z_])([a-z_]+)\[(\d+)\]|\.?(?<![a-z_])([a-z_]+)(?=\.|$)/g),
  ];
  if (segments.length === 0) return actionPath;
  const parts: string[] = [];
  for (const [, name, indexText, bare] of segments) {
    const index = indexText === undefined ? undefined : Number(indexText) + 1;
    switch (name ?? bare) {
      case "actions": {
        parts.push(`Step ${index}`);
        break;
      }
      case "choose": {
        parts.push(`branch ${index}`);
        break;
      }
      case "else": {
        parts.push("else");
        if (index !== undefined) parts.push(`step ${index}`);
        break;
      }
      case "sequence": {
        parts.push(`step ${index}`);
        break;
      }
      case "parallel": {
        parts.push(`lane ${index}`);
        break;
      }
      case "repeat": {
        parts.push(index === undefined ? "loop" : `loop step ${index}`);
        break;
      }
      default: {
        return actionPath;
      }
    }
  }
  return parts.join(" › ");
}

/**
 * One line on what happened to a step, for the step list. The reason of a
 * failure and its raw error are in the explanation above the list; only a
 * failed step is red.
 */
export function stepNote({
  step,
  runOver = false,
}: {
  step: Pick<AutomationRunStep, "status" | "errorMessage">;
  runOver?: boolean;
}): { text: string; tone: "danger" | "neutral" } | undefined {
  if (step.errorMessage === CONDITION_GATE_MESSAGE) {
    return { text: "The condition was not met, so the run ended here on purpose.", tone: "neutral" };
  }
  if (step.status === "failed") return { text: "Failed", tone: "danger" };
  if (step.status === "waiting") {
    return { text: runOver ? "It was still waiting when the run ended" : "Waiting", tone: "neutral" };
  }
  if (step.status !== "skipped") return undefined;
  return {
    text:
      step.errorMessage === "disabled"
        ? "Skipped: this step is switched off"
        : "Skipped: it was not needed in this run",
    tone: "neutral",
  };
}
