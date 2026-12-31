/** The recorded ids plus the ones the tree has and the record does not. */
export function addNewIds({
  recorded,
  current,
}: {
  recorded: readonly string[];
  current: readonly string[];
}): { next: string[]; added: string[] } {
  const known = new Set(recorded);
  const added = current.filter((id) => !known.has(id));
  return { next: [...recorded, ...added].toSorted(), added };
}

/** The record plus its missing keys. A key that is there keeps its value. */
export function addNewKeys({
  recorded,
  current,
}: {
  recorded: Readonly<Record<string, unknown>>;
  current: Readonly<Record<string, unknown>>;
}): { next: Record<string, unknown>; added: string[] } {
  const added = Object.keys(current).filter((key) => !(key in recorded));
  const next = Object.fromEntries(
    [...Object.entries(recorded), ...added.map((key) => [key, current[key]] as const)].toSorted(
      ([a], [b]) => a.localeCompare(b),
    ),
  );
  return { next, added };
}
