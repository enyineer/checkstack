/** The suggestions that match what has been typed, best first. */
export function filterSuggestions({
  suggestions,
  query,
  limit = 8,
}: {
  suggestions: readonly string[];
  query: string;
  limit?: number;
}): string[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return suggestions.slice(0, limit);
  const starts: string[] = [];
  const contains: string[] = [];
  for (const suggestion of suggestions) {
    const lower = suggestion.toLowerCase();
    if (lower === needle) continue;
    if (lower.startsWith(needle)) starts.push(suggestion);
    else if (lower.includes(needle)) contains.push(suggestion);
  }
  return [...starts, ...contains].slice(0, limit);
}

/** The next highlighted index after an arrow key, wrapping nowhere. */
export function moveActive({
  active,
  count,
  direction,
}: {
  active: number;
  count: number;
  direction: "down" | "up";
}): number {
  if (count === 0) return -1;
  if (direction === "down") return Math.min(active + 1, count - 1);
  return Math.max(active - 1, 0);
}
