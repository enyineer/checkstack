import { formatDuration, STATUS_WORD, type StatusKind } from "@checkstack/common";

/**
 * The right-aligned mono meta of a status row in a list ("degraded 41 min",
 * "down", ""): the lowercase status word plus how long it has held, when known.
 * An `up` row says nothing (the glyph already does), so the meta column only
 * ever draws the eye to a problem. Pure.
 */
export function statusMetaText({
  status,
  since,
  now,
}: {
  status: StatusKind;
  /** When the status began; omitted or null = unknown, so just the word. */
  since?: Date | null;
  now: Date;
}): string {
  if (status === "up") return "";
  const word = status === "nodata" ? "no data" : STATUS_WORD[status].toLowerCase();
  if (!since) return word;
  const held = formatDuration({
    ms: Math.max(0, now.getTime() - since.getTime()),
    style: "compact",
    smallest: "min",
    maxParts: 1,
  });
  return `${word} ${held}`;
}
