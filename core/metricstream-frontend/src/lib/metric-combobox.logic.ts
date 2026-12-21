/**
 * What the metric field shows: the chosen metric while it is closed, and what
 * the person is typing while it is open (so the whole list stays reachable
 * instead of being filtered down to the chosen name).
 */
export function comboboxInputValue({
  open,
  query,
  chosen,
}: {
  open: boolean;
  query: string;
  chosen: string | undefined;
}): string {
  if (open) return query;
  return chosen ?? "";
}

/** The server-side filter for typed text: nothing typed lists everything. */
export function serverQuery({ typed }: { typed: string }): string | undefined {
  const trimmed = typed.trim();
  return trimmed === "" ? undefined : trimmed;
}
