/**
 * Human labels for runs: what a run was ABOUT and where a step sits, so the
 * runs list and run page read "Jira Issue Lifecycle · OPS-1 · closed" and
 * "Step 1 › branch 3 › step 1" instead of event ids and `actions[0].choose[2]`.
 */
import { ACTION_KIND_META } from "../editor/action-helpers";

/** The editor's name for a kind of step; a kind this version does not know stays as stored. */
export function describeStepKind({ kind }: { kind: string }): string {
  return Object.values(ACTION_KIND_META).find((meta) => meta.kind === kind)?.label ?? kind;
}

/**
 * Payload fields that name the thing a trigger is about, in priority order.
 * Triggers across plugins use these conventional names (a Jira issue key, an
 * incident / maintenance title, a system name).
 */
const SUBJECT_FIELDS = ["issueKey", "title", "systemName", "name"] as const;
/** Payload fields that say what happened to it (lifecycle phase, event kind). */
const PHASE_FIELDS = ["lifecycle", "event", "newStatus"] as const;

export function describeRunSubject({
  payload,
  contextKey,
}: {
  payload: Record<string, unknown> | undefined;
  contextKey: string | null | undefined;
}): string | undefined {
  const pick = (fields: ReadonlyArray<string>): string | undefined => {
    for (const field of fields) {
      const value = payload?.[field];
      if (typeof value === "string" && value.trim().length > 0) return value.trim();
    }
    return undefined;
  };
  const subject = pick(SUBJECT_FIELDS) ?? contextKey ?? undefined;
  const phase = pick(PHASE_FIELDS);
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
