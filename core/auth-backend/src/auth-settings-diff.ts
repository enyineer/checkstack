/**
 * The top-level auth settings that differ between two snapshots, by name only
 * (values can hold secrets and are never logged). `strategySettings` is broken
 * down per strategy id so the log says which sign-in method changed. Pure.
 */
export function changedAuthSettingKeys({
  before,
  after,
}: {
  before: Record<string, unknown> | undefined;
  after: Record<string, unknown>;
}): string[] {
  if (before === undefined) return [];
  const changed: string[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[key];
    const b = after[key];
    if (key === "strategySettings" && Array.isArray(a) && Array.isArray(b)) {
      const byId = (list: unknown[]) =>
        new Map(
          list.map((entry) => [
            String((entry as { id?: unknown }).id),
            JSON.stringify(entry),
          ]),
        );
      const left = byId(a);
      const right = byId(b);
      for (const id of new Set([...left.keys(), ...right.keys()])) {
        if (left.get(id) === right.get(id)) continue;
        // A strategy absent from the previous build was registered after it
        // (a sign-in plugin that finished starting later), not edited.
        changed.push(
          left.has(id) ? `strategy ${id}` : `strategy ${id} (newly registered)`,
        );
      }
      continue;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) changed.push(key);
  }
  return changed;
}
