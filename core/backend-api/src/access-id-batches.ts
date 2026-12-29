/** Max ids per auth call: the auth service's own cap on `objectIds`. */
export const ACCESS_IDS_PER_CALL = 500;

/**
 * Ask the auth service about any number of ids, `ACCESS_IDS_PER_CALL` at a time
 * and one call after the other, so a list longer than its cap is answered
 * instead of rejected. A failed call throws.
 */
export async function listAccessibleInBatches({
  objectIds,
  list,
}: {
  objectIds: Iterable<string>;
  list: (batch: string[]) => Promise<string[]>;
}): Promise<string[]> {
  const unique = [...new Set(objectIds)];
  const accessible: string[] = [];
  for (let i = 0; i < unique.length; i += ACCESS_IDS_PER_CALL) {
    accessible.push(...(await list(unique.slice(i, i + ACCESS_IDS_PER_CALL))));
  }
  return accessible;
}
