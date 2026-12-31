import { formatDuration } from "@checkstack/common";

/**
 * The incident's end: its stored resolve time, else the time of the update that
 * resolved it (newest one wins), else its last change. `undefined` while it is
 * still active.
 */
export function incidentResolvedAt({
  status,
  resolvedAt,
  updatedAt,
  updates,
}: {
  status: string;
  resolvedAt?: Date | undefined;
  updatedAt: Date;
  updates: ReadonlyArray<{ statusChange?: string | undefined; createdAt: Date }>;
}): Date | undefined {
  if (status !== "resolved") return undefined;
  if (resolvedAt) return resolvedAt;
  const resolving = updates
    .filter((update) => update.statusChange === "resolved")
    .map((update) => update.createdAt.getTime())
    .toSorted((a, b) => b - a)[0];
  return resolving === undefined ? updatedAt : new Date(resolving);
}

/**
 * How long the incident lasted: `createdAt` to the resolve time for a resolved
 * incident (a fixed figure that never grows again), or to `now` while it is
 * active. `ended` says which, so the page can say "Resolved after".
 */
export function incidentDuration({
  createdAt,
  resolvedAt,
  now,
}: {
  createdAt: Date;
  resolvedAt: Date | undefined;
  now: Date;
}): { text: string; ended: boolean } {
  const end = resolvedAt ?? now;
  return {
    text: formatDuration({
      ms: Math.max(0, end.getTime() - createdAt.getTime()),
      style: "words",
      smallest: "min",
    }),
    ended: resolvedAt !== undefined,
  };
}
