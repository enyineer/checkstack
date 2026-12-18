import type { OnCallResult, Shift } from "@checkstack/oncall-common";

/** "Alice", "Alice and Bob", "Alice, Bob and Carol"; unnamed people count as "someone". */
export function joinNames({ shifts }: { shifts: readonly Shift[] }): string {
  const names = [
    ...new Set(shifts.map((s) => s.user.name ?? s.user.userId ?? "someone")),
  ];
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export type OnCallTone = "on-call" | "gap" | "unattached";

export interface OnCallSummary {
  tone: OnCallTone;
  /** The headline: who is on call, or why nobody is. */
  headline: string;
  /** "From Mon 9:00" etc. is left to the view; this is the next person. */
  next: { names: string; start: Date } | null;
  /** "Inherited from the group Payments" or null when the target's own. */
  inheritedFrom: string | null;
  /** Levels after the first, as "Level 2 after 15 min: Carol". */
  followUps: string[];
}

const KIND_WORD = { system: "system", group: "group", team: "team" } as const;

/**
 * Pure: what a card says about an on-call answer. `targetKind` is what the
 * card was opened for, so it can say "inherited from the group X" when the
 * answer came from somewhere else.
 */
export function summarizeOnCall({
  result,
  targetKind,
}: {
  result: OnCallResult;
  targetKind: "system" | "group" | "team";
}): OnCallSummary {
  if (!result.attached) {
    return {
      tone: "unattached",
      headline: "Nobody is set up to be on call",
      next: null,
      inheritedFrom: null,
      followUps: [],
    };
  }
  const current = joinNames({ shifts: result.current });
  const nextStart = result.next[0]?.start;
  const source = result.source;
  const inherited =
    source && source.kind !== targetKind
      ? `Inherited from the ${KIND_WORD[source.kind]} ${source.name ?? "(unnamed)"}`
      : null;
  const followUps = result.escalation.slice(1).map((level) => {
    const who = level.users
      .map((u) => u.name ?? u.userId ?? "someone")
      .join(", ");
    return `Then after ${result.escalation[level.position - 1]?.timeoutMinutes ?? level.timeoutMinutes} min: ${who || "nobody"}`;
  });
  return {
    tone: result.current.length > 0 ? "on-call" : "gap",
    headline:
      result.current.length > 0
        ? current
        : "Nobody right now: the schedule has a gap",
    next:
      nextStart && result.next.length > 0
        ? { names: joinNames({ shifts: result.next }), start: nextStart }
        : null,
    inheritedFrom: inherited,
    followUps,
  };
}

/**
 * The fixed-size chunk of `ids` that contains `id` (chunks are consecutive
 * runs of `size`). Every row of a long table asks for its own chunk, so rows
 * of one chunk share a request and no row is silently dropped past the cap.
 * An id that is not in the list gets a chunk of just itself.
 */
export function chunkContaining({
  ids,
  id,
  size,
}: {
  ids: readonly string[];
  id: string;
  size: number;
}): string[] {
  const index = ids.indexOf(id);
  if (index === -1) return [id];
  const start = Math.floor(index / size) * size;
  return ids.slice(start, start + size);
}
