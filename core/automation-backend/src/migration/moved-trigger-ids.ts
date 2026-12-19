/**
 * Trigger ids that moved to another plugin before 1.0.
 *
 * `automation.numeric_state` is now contributed by the health-check plugin as
 * `healthcheck.numeric_state` (the platform ships no health-specific trigger).
 * Drizzle migration 0020 rewrote every stored reference; this keeps a GitOps
 * file that still names the old id from writing it back. The trigger also keeps
 * the old id as an alias.
 */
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

/** Rewrite every moved trigger id in a definition. Pure and idempotent. */
export function rewriteMovedTriggerIds(definition: Record<string, unknown>): {
  definition: Record<string, unknown>;
  rewritten: number;
} {
  const { value, count } = rewriteValue(definition);
  return {
    definition: count > 0 ? (value as Record<string, unknown>) : definition,
    rewritten: count,
  };
}
