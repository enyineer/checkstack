/**
 * The words that stand for a record whose name cannot be resolved. A record's
 * id is never its name, neither on screen nor in stored text or messages.
 * First use the last known name; these are for when there is none.
 */
export function unknownName({ thing }: { thing: string }): string {
  return `Unknown ${thing}`;
}

/**
 * Whether a stored name is not a real one: the neutral words of
 * {@link unknownName}, or the record's own id (written by release candidates).
 */
export function isMissingName({
  name,
  id,
  thing,
}: {
  name: string;
  id: string;
  thing: string;
}): boolean {
  return name === id || name === unknownName({ thing });
}
