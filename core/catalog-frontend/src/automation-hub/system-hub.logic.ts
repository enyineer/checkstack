import type {
  RunStatus,
  SystemAutomationRuns,
} from "@checkstack/automation-common";
import type { SystemTabState } from "@checkstack/catalog-common";

/**
 * The ONE query input the Automations tab body and its state probe share, so
 * the tab badge costs no extra request. 50 runs across all automations is the
 * most recent window; the tab shows the latest few per automation.
 */
export function systemRunsQueryInput({ systemId }: { systemId: string }) {
  return { systemId, limit: 50 } as const;
}

/** Runs shown per automation before "and N more" in the tab. */
export const RUNS_PER_AUTOMATION = 5;

type SystemRunsAutomation = SystemAutomationRuns["automations"][number];

/** A run somebody should look at: it failed, or went on after a failed step. */
const needsALook = (run: SystemRunsAutomation["runs"][number]): boolean =>
  run.status === "failed" || run.failedSteps > 0;

/** One automation of the tab: its latest runs and how it last went. */
export interface SystemRunGroup {
  id: string;
  name: string;
  enabled: boolean;
  /** Newest first, at most {@link RUNS_PER_AUTOMATION}. */
  recentRuns: SystemAutomationRuns["automations"][number]["runs"];
  /** Runs of this automation in the window beyond `recentRuns`. */
  hiddenRunCount: number;
  /** Status of the newest run. */
  lastStatus: RunStatus;
  lastStartedAt: Date;
  /** Failed runs in the window. */
  failedCount: number;
}

/**
 * Groups for the tab: automations with at least one run, the one that ran
 * most recently first (ties by name), each with its newest runs. Pure.
 */
export function summarizeSystemRuns({
  automations,
}: {
  automations: readonly SystemRunsAutomation[] | undefined;
}): SystemRunGroup[] {
  const groups: SystemRunGroup[] = [];
  for (const automation of automations ?? []) {
    const runs = automation.runs.toSorted(
      (a, b) => b.startedAt.getTime() - a.startedAt.getTime(),
    );
    const newest = runs[0];
    if (!newest) continue;
    groups.push({
      id: automation.id,
      name: automation.name,
      enabled: automation.enabled,
      recentRuns: runs.slice(0, RUNS_PER_AUTOMATION),
      hiddenRunCount: Math.max(0, runs.length - RUNS_PER_AUTOMATION),
      lastStatus: newest.status,
      lastStartedAt: newest.startedAt,
      failedCount: runs.filter((run) => needsALook(run)).length,
    });
  }
  return groups.toSorted(
    (a, b) =>
      b.lastStartedAt.getTime() - a.lastStartedAt.getTime() ||
      a.name.localeCompare(b.name),
  );
}

/**
 * Tab-bar state of the Automations tab: visible only when an automation acted
 * on the system (no "add the first automation" state, automations are not
 * authored per system). Count = automations that ran; red numerator =
 * automations whose newest run failed.
 */
export function automationsTabState({
  automations,
  loading,
}: {
  automations: readonly SystemRunsAutomation[] | undefined;
  loading: boolean;
}): SystemTabState {
  const groups = summarizeSystemRuns({ automations });
  return {
    visible: groups.length > 0,
    count: groups.length,
    problemCount: groups.filter(({ recentRuns: [newest] }) => newest && needsALook(newest)).length,
    loading,
  };
}
