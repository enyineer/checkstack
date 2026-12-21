/**
 * How the speech library prints sizes. One place, so a download size and a
 * memory size never disagree ("1200 MB" next to "1.2 GB") and an unknown size
 * is never rounded up to a made-up "1 MB".
 */

const KB = 1000;
const MB = 1_000_000;
const GB = 1_000_000_000;

/** `1.2` -> "1.2", `1` -> "1": one decimal, no trailing ".0". */
function trimmed(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

/** A byte count as "480 KB", "5 MB" or "1.2 GB"; undefined when the size is not known (0 or less). */
export function formatBytes({ bytes }: { bytes: number }): string | undefined {
  if (!Number.isFinite(bytes) || bytes <= 0) return undefined;
  if (bytes >= GB) return `${trimmed(bytes / GB)} GB`;
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  if (bytes >= KB) return `${Math.round(bytes / KB)} KB`;
  return `${bytes} bytes`;
}

/** A size for a line of text: the formatted size, or "Size unknown". */
export function sizeText({ bytes }: { bytes: number }): string {
  return formatBytes({ bytes }) ?? "Size unknown";
}

/** Megabytes of memory or disk as "512 MB" or "1.2 GB" (1000 MB and up are GB). */
export function formatMegabytes({ mb }: { mb: number }): string {
  return mb >= 1000 ? `${trimmed(mb / 1000)} GB` : `${Math.round(mb)} MB`;
}
