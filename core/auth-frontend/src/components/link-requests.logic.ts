/** Selected requests an admin can still decide (pending and not expired). */
export function decidableRequestIds({
  requests,
  selectedIds,
}: {
  requests: readonly { id: string; status: string; expired: boolean }[];
  selectedIds: ReadonlySet<string>;
}): string[] {
  return requests
    .filter((r) => selectedIds.has(r.id) && r.status === "pending" && !r.expired)
    .map((r) => r.id);
}

/** One line summarizing a decide call's per-request results. */
export function decisionToastText({
  results,
}: {
  results: readonly { outcome: string }[];
}): string {
  const count = (outcome: string) =>
    results.filter((r) => r.outcome === outcome).length;
  const parts: string[] = [];
  const approved = count("approved");
  const denied = count("denied");
  if (approved > 0) parts.push(`${approved} approved`);
  if (denied > 0) parts.push(`${denied} denied`);
  const skipped = results.length - approved - denied;
  if (skipped > 0) {
    parts.push(
      `${skipped} skipped (expired, already decided, already connected elsewhere or the user has more access than you)`,
    );
  }
  return parts.length > 0 ? `${parts.join(", ")}.` : "Nothing to decide.";
}
