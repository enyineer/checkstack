import { isInternalSecretName } from "@checkstack/secrets-common";
import type { SecretBackend } from "@checkstack/secrets-backend-api";
import { listAllSecretMetadata } from "./list-all";
import type { SecretBackendRegistry } from "./secret-backend-registry";

/**
 * The name lookup behind `secrets.secret` team grants. Bound to the registry
 * itself, so a store registered later is asked too.
 */
export function createExistingSecretsLookup({
  backends,
  getActiveBackendId,
  loadChosenBackendId,
}: {
  backends: Pick<SecretBackendRegistry, "list" | "has">;
  /** The store in use: the chosen one, or the default while that is missing. */
  getActiveBackendId: () => Promise<string>;
  /** The store that was saved, installed or not. */
  loadChosenBackendId: () => Promise<string | undefined>;
}): (names: readonly string[]) => Promise<Set<string>> {
  return async (names) => {
    const chosen = await loadChosenBackendId();
    return findExistingSecretNames({
      names,
      backends: backends.list(),
      activeBackendId: await getActiveBackendId(),
      missingBackendId: chosen && !backends.has(chosen) ? chosen : undefined,
    });
  };
}

/**
 * Which of `names` exist in ANY registered store. Switching the store neither
 * copies nor deletes secrets, so one that only the previous store holds still
 * exists: whoever cleans up after deleted secrets (team ownership) must not
 * take it for deleted.
 *
 * The active store is asked first, the others only for names it does not hold.
 * Throws when a name is still open and a store cannot answer or is not
 * installed: "unknown" is never reported as "missing".
 */
export async function findExistingSecretNames({
  names,
  backends,
  activeBackendId,
  missingBackendId,
}: {
  names: readonly string[];
  backends: readonly SecretBackend[];
  activeBackendId: string;
  /** The store that was chosen but whose plugin is not installed right now. */
  missingBackendId?: string;
}): Promise<Set<string>> {
  const open = new Set(names.filter((name) => !isInternalSecretName(name)));
  const known = new Set<string>();
  const activeFirst = backends.toSorted(
    (a, b) =>
      Number(b.id === activeBackendId) - Number(a.id === activeBackendId),
  );
  for (const backend of activeFirst) {
    if (open.size === 0) break;
    for (const { name } of await listAllSecretMetadata({ backend })) {
      if (open.delete(name)) known.add(name);
    }
  }
  if (open.size > 0 && missingBackendId !== undefined) {
    throw new Error(
      `Cannot tell whether every secret still exists: the store "${missingBackendId}" is not installed.`,
    );
  }
  return known;
}
