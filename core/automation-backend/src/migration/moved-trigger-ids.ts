/**
 * Trigger ids that moved to another plugin before 1.0.
 *
 * `automation.numeric_state` is now contributed by the health-check plugin as
 * `healthcheck.numeric_state` (the platform ships no health-specific trigger).
 * Drizzle migration 0020 rewrote every stored reference; this keeps a GitOps
 * file that still names the old id from writing it back. The trigger also keeps
 * the old id as an alias.
 *
 * A trigger without an `id` goes by one derived from its event, so the move
 * changed that too. A definition that still refers to the former id gets it as
 * the explicit id of the trigger (stored rows: migration 0027, same rule).
 */
import { deriveTriggerId } from "@checkstack/automation-common";

export const MOVED_TRIGGER_IDS: Readonly<Record<string, string>> = {
  "automation.numeric_state": "healthcheck.numeric_state",
};

function rewriteString(text: string): { value: string; count: number } {
  let value = text;
  let count = 0;
  for (const [from, to] of Object.entries(MOVED_TRIGGER_IDS)) {
    if (!value.includes(from)) continue;
    count += value.split(from).length - 1;
    value = value.replaceAll(from, to);
  }
  return { value, count };
}

function rewriteValue(value: unknown): { value: unknown; count: number } {
  if (typeof value === "string") return rewriteString(value);
  if (Array.isArray(value)) {
    let count = 0;
    const items = value.map((item) => {
      const rewritten = rewriteValue(item);
      count += rewritten.count;
      return rewritten.value;
    });
    return { value: count > 0 ? items : value, count };
  }
  if (value !== null && typeof value === "object") {
    let count = 0;
    const entries = Object.entries(value).map(([key, item]) => {
      const rewritten = rewriteValue(item);
      count += rewritten.count;
      return [key, rewritten.value] as const;
    });
    return { value: count > 0 ? Object.fromEntries(entries) : value, count };
  }
  return { value, count: 0 };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Give a moved trigger without an id the one it went by before, when the
 * definition refers to that id and nowhere to the new one.
 */
function keepReferencedIds(definition: Record<string, unknown>): {
  definition: Record<string, unknown>;
  count: number;
} {
  let { triggers } = definition;
  if (!Array.isArray(triggers)) return { definition, count: 0 };
  const text = JSON.stringify(definition);
  let count = 0;
  for (const [from, to] of Object.entries(MOVED_TRIGGER_IDS)) {
    const formerId = deriveTriggerId(from);
    if (!text.includes(formerId) || text.includes(deriveTriggerId(to))) continue;
    const list = triggers as unknown[];
    if (list.some((trigger) => asRecord(trigger)?.id === formerId)) continue;
    triggers = list.map((raw) => {
      const trigger = asRecord(raw);
      if (trigger?.event !== to || trigger.id !== undefined) return raw;
      count += 1;
      return { ...trigger, id: formerId };
    });
  }
  return { definition: count > 0 ? { ...definition, triggers } : definition, count };
}

/** Rewrite every moved trigger id in a definition. Pure and idempotent. */
export function rewriteMovedTriggerIds(definition: Record<string, unknown>): {
  definition: Record<string, unknown>;
  rewritten: number;
} {
  const { value, count } = rewriteValue(definition);
  const kept = keepReferencedIds(count > 0 ? (value as Record<string, unknown>) : definition);
  return { definition: kept.definition, rewritten: count + kept.count };
}
