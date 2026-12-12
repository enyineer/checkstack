import { readSystemFilter } from "@checkstack/common";

/**
 * The health-check editor route param (`configId`) is either a persisted
 * configuration id or the literal `"new"` sentinel for an unsaved check.
 *
 * Plugin editor sections mount on this id and fire parent-scoped queries whose
 * `enabled: !!configurationId` guard is DEFEATED by the truthy `"new"`
 * sentinel. Collapsing it to `undefined` restores those guards.
 */
export function resolvePersistedConfigId(
  configId: string | undefined,
): string | undefined {
  return configId && configId !== "new" ? configId : undefined;
}

/** What the create route (`/health-checks/new`) starts the editor with. */
export interface CreatePrefill {
  /** A check type picked elsewhere (`?strategy=`, kept for old links). */
  strategyId?: string;
  /** A system to assign the new check to (`?system=`, or the legacy `?systemId=`). */
  systemId?: string;
}

/**
 * Read the create route's prefill from the query (`?strategy=`, `?system=`).
 * Every entry point (the empty list, a system page, onboarding) links here.
 */
export function resolveCreatePrefill({
  search,
}: {
  search: URLSearchParams;
}): CreatePrefill {
  const strategyId = search.get("strategy") || undefined;
  const systemId = readSystemFilter({ searchParams: search });
  return {
    ...(strategyId ? { strategyId } : {}),
    ...(systemId ? { systemId } : {}),
  };
}
