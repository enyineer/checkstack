/** True when two id lists hold the same ids (order does not matter). */
export function sameIds({
  a,
  b,
}: {
  a: readonly string[];
  b: readonly string[];
}): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}
