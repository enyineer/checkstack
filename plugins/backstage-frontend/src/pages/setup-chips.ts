/**
 * The tone of a count chip on the Backstage setup page. The tone follows the
 * VALUE, never the topic: a count of zero is neutral (a "0 ambiguous keys" chip
 * must not read as a warning), only a non-zero count takes the given tone. A
 * `neutral` tone stays muted at any value (an informational count).
 */
export function chipToneClass({
  count,
  tone,
}: {
  count: number;
  tone: "ok" | "warn" | "down" | "neutral";
}): string {
  if (count === 0 || tone === "neutral") {
    return "border-border bg-card text-muted-foreground";
  }
  const toneClass: Record<"ok" | "warn" | "down", string> = {
    ok: "text-status-up-text",
    warn: "text-status-degraded-text",
    down: "text-status-down-text",
  };
  return `border-border bg-card ${toneClass[tone]}`;
}
