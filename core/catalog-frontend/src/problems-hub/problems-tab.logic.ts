import type { ProblemCounts } from "@checkstack/problems-common";
import type { SystemTabState } from "@checkstack/catalog-common";

/**
 * Input of the per-system problem count: the system and the page's
 * environment filter (an id also counts problems not tied to an environment;
 * null = all environments, so no filter).
 */
export function systemProblemCountsInput({
  systemId,
  environmentId,
}: {
  systemId: string;
  environmentId: string | null;
}): { systemIds: string[]; environmentId?: string } {
  return environmentId === null
    ? { systemIds: [systemId] }
    : { systemIds: [systemId], environmentId };
}

/**
 * The Problems tab shows only while something is not over (open, recovering
 * or flapping). Every one of them counts as a problem in the red badge; a
 * total beside it would be the same number twice.
 */
export function problemsTabState({
  counts,
  loading,
}: {
  counts: ProblemCounts | undefined;
  loading: boolean;
}): SystemTabState {
  const total = counts?.total ?? 0;
  return { visible: total > 0, problemCount: total, loading };
}
