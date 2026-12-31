/** Every string in a JSON-like value. */
export function stringLeaves(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap((entry) => stringLeaves(entry));
}
