/**
 * Names of the things an explanation mentions, as the READER may see them.
 *
 * The explanation itself is pure. It asks for names through a lookup, so it is
 * built twice: the first pass records which ids it mentions, then their names
 * are read once, and the second pass writes them. An id the reader may not
 * see, or that no longer exists, is never shown as an id.
 */
export type NamedKind = "system" | "environment";

/** The name of one thing, e.g. `Orders API`, or words that say it is not visible. */
export type ReaderName = (args: { kind: NamedKind; id: string }) => string;

const UNKNOWN: Record<NamedKind, string> = {
  system: "a system you cannot see",
  environment: "an environment you cannot see",
};

/** A lookup that knows no name; for tests and for callers without a reader. */
export const noNames: ReaderName = ({ kind }) => UNKNOWN[kind];

export async function explainWithNames<T>({
  explain,
  loadNames,
}: {
  explain: (name: ReaderName) => T | Promise<T>;
  loadNames: (args: { kind: NamedKind; ids: string[] }) => Promise<ReadonlyMap<string, string>>;
}): Promise<T> {
  const asked: Record<NamedKind, Set<string>> = {
    system: new Set(),
    environment: new Set(),
  };
  const first = await explain(({ kind, id }) => {
    asked[kind].add(id);
    return UNKNOWN[kind];
  });
  const kinds = (["system", "environment"] as const).filter(
    (kind) => asked[kind].size > 0,
  );
  if (kinds.length === 0) return first;
  const names = new Map(
    await Promise.all(
      kinds.map(async (kind) => {
        const found = await loadNames({ kind, ids: [...asked[kind]] }).catch(
          () => new Map<string, string>(),
        );
        return [kind, found] as const;
      }),
    ),
  );
  return explain(({ kind, id }) => names.get(kind)?.get(id) ?? UNKNOWN[kind]);
}
