/** Compares what an API answered before and after an upgrade. */

/**
 * Values that move on their own while the platform runs, and texts and schemas
 * that belong to the code and not to the instance.
 */
const NOT_STORED = new Set([
  // Clocks and counters.
  "at", "current", "next", "start", "end", "daysRemaining", "durationMs", "lastBadAt", "lastDeliveredAt", "lastPingAt",
  "lastRunAt", "lastSeenAt", "lastSyncAt", "lastUsedAt", "lastVisitAt", "visitedAt", "nextDeadline", "nextRotationAt", "pendingCount",
  "progress", "state_since", "timeline", "usage",
  // What each pod has on its disk; checked by using it.
  "pods", "files", "downloadBytes",
  // Texts and form schemas of the code (`meta`: the catalog of speech engines).
  "meta",
  "schema", "licenses", "summary", "pros", "cons", "requirements", "description", "displayName",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const keyOf = (value: unknown): string | undefined => {
  if (!isRecord(value)) return undefined;
  for (const key of ["id", "key", "name", "externalId", "configurationId", "environmentId", "strategyId", "resourceKey", "entityRef"]) {
    if (typeof value[key] === "string") return `${key}=${value[key]}`;
  }
  return isRecord(value.meta) ? keyOf(value.meta) : undefined;
};

/** Everything of `before` that `after` no longer says. Additions are fine. */
export function lost({ before, after, path = "" }: { before: unknown; after: unknown; path?: string }): string[] {
  if (Array.isArray(before)) {
    if (!Array.isArray(after)) return [`${path}: no longer a list`];
    return before.flatMap((item, index) => {
      const key = keyOf(item);
      if (key !== undefined) {
        const matches = after.filter((other) => keyOf(other) === key);
        if (matches.length === 0) return [`${path}[${key}] is gone`];
        // A key may repeat (one entity linked to two systems): any equal one will do.
        const differences = matches.map((other) => lost({ before: item, after: other, path: `${path}[${key}]` }));
        return differences.toSorted((a, b) => a.length - b.length)[0] ?? [];
      }
      if (isRecord(item)) return lost({ before: item, after: after[index], path: `${path}[${index}]` });
      return after.some((other) => JSON.stringify(other) === JSON.stringify(item))
        ? []
        : [`${path} lost ${JSON.stringify(item)}`];
    });
  }
  if (isRecord(before)) {
    if (!isRecord(after)) return [`${path}: ${JSON.stringify(after)} instead of an object`];
    return Object.entries(before)
      .filter(([key]) => !NOT_STORED.has(key))
      .flatMap(([key, value]) => lost({ before: value, after: after[key], path: `${path}.${key}` }));
  }
  return before === after ? [] : [`${path}: ${JSON.stringify(before)} became ${JSON.stringify(after)}`];
}
