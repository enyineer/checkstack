/**
 * The anonymous privacy filter behind `AuthService.filterPublicObjectIds`.
 *
 * An anonymous caller holds no team grants, so it may see an object only when
 * the object is NOT team-private. The per-type private-id set is read from the
 * shared platform cache first; on a miss (or a cache outage) it is loaded from
 * auth-backend, whose handler is the cache's only writer. Pure over its
 * injected I/O so the fail-closed and cache-first decisions are unit-tested.
 */
export async function filterPublicObjectIds({
  objectIds,
  readCachedPrivateIds,
  loadPrivateIds,
  onCacheError,
  onLoadError,
}: {
  objectIds: string[];
  /** Cached private ids of the type, `undefined` on a miss. May throw. */
  readCachedPrivateIds: () => Promise<string[] | undefined>;
  /** Authoritative private ids of the type (auth-backend S2S). May throw. */
  loadPrivateIds: () => Promise<string[]>;
  onCacheError: (error: unknown) => void;
  onLoadError: (error: unknown) => void;
}): Promise<string[]> {
  if (objectIds.length === 0) return [];
  let privateIds: string[] | undefined;
  try {
    privateIds = await readCachedPrivateIds();
  } catch (error) {
    // A cache outage degrades to the authoritative load, never a failure.
    onCacheError(error);
  }
  if (privateIds === undefined) {
    try {
      privateIds = await loadPrivateIds();
    } catch (error) {
      // SECURITY: fail closed - hide every object when privacy is unknown.
      onLoadError(error);
      return [];
    }
  }
  const hidden = new Set(privateIds);
  return objectIds.filter((id) => !hidden.has(id));
}
