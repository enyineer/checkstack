/** Both lists hold the same system ids, in any order. */
export function sameSystems({
  a,
  b,
}: {
  a: readonly string[];
  b: readonly string[];
}): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((id) => right.has(id));
}
