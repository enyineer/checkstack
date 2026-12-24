import type { StatusKind } from "@checkstack/common";
import type {
  GetIssuesOutput,
  TriageGroup,
  TriageIssue,
  TriageIssueDraft,
} from "@checkstack/triage-common";
import { filterByEnvironment, summarize } from "./aggregate";

/**
 * Pure counts behind the two "not listed, but worth a line" results of
 * `getIssues`: early signals and the systems outside the requested scope.
 * Both run on the SAME inputs as the listed groups (the gated drafts, the
 * caller's readable systems, the environment filter), so a number can never
 * count a system the list itself would not show.
 */

/**
 * The systems with at least one early signal that the caller may count: in the
 * requested scope (`scopeSystemIds`, `null` = everywhere), readable by the
 * caller (`readable`, `null` = the directory cannot tell) and in the
 * environment (an environment-less signal applies everywhere). The drafts are
 * already gated per principal.
 */
export function earlySignalSystemIds({
  drafts,
  scopeSystemIds,
  readable,
  environmentId,
}: {
  drafts: readonly TriageIssueDraft[];
  scopeSystemIds: ReadonlySet<string> | null;
  readable: ReadonlySet<string> | null;
  environmentId: string | null | undefined;
}): string[] {
  const systems = new Set<string>();
  for (const draft of drafts) {
    if (scopeSystemIds && !scopeSystemIds.has(draft.systemId)) continue;
    if (readable && !readable.has(draft.systemId)) continue;
    const draftEnvironment = draft.environmentId ?? null;
    if (environmentId && draftEnvironment !== null && draftEnvironment !== environmentId) {
      continue;
    }
    systems.add(draft.systemId);
  }
  return [...systems].toSorted();
}

/** Early signals as `getIssues` returns them: `null` when there are none. */
export function earlySignalsResult({
  systemIds,
  href,
}: {
  systemIds: readonly string[];
  href: string | null;
}): GetIssuesOutput["earlySignals"] {
  if (systemIds.length === 0 || href === null) return null;
  return { systemCount: systemIds.length, href };
}

/**
 * How many systems outside the scope are Down or Degraded.
 *
 * `groups` are the visible groups built from the OUT-of-scope issues (the same
 * `buildGroups` as the listed ones, so acknowledgements, snoozes and the
 * environment filter agree); a group also stands for the downstream systems
 * folded under it, each of which is counted by its own status.
 */
export function countOutsideScope({
  groups,
  issuesBySystem,
  environmentId,
  isExplained = () => false,
}: {
  groups: readonly Pick<TriageGroup, "systemId" | "status" | "downstreamSystemIds">[];
  issuesBySystem: ReadonlyMap<string, readonly TriageIssue[]>;
  environmentId: string | null | undefined;
  /** The system's problems are listed another way (a spanning issue): not counted twice. */
  isExplained?: (systemId: string) => boolean;
}): { down: number; degraded: number } {
  const tally = { down: 0, degraded: 0 };
  const count = (status: StatusKind | null): void => {
    if (status === "down") tally.down++;
    else if (status === "degraded") tally.degraded++;
  };
  for (const group of groups) {
    if (!isExplained(group.systemId)) count(group.status);
    for (const downstreamId of group.downstreamSystemIds) {
      if (isExplained(downstreamId)) continue;
      const issues = filterByEnvironment({
        issues: issuesBySystem.get(downstreamId) ?? [],
        environmentId,
      });
      count(issues.length > 0 ? summarize({ issues }).status : null);
    }
  }
  return tally;
}
