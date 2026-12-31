import type { InferClient } from "@checkstack/common";
import type { HealthCheckApi } from "@checkstack/healthcheck-common";
import type { TerminalEntry, Tone } from "@checkstack/ui";

type SystemStatuses = Awaited<
  ReturnType<InferClient<typeof HealthCheckApi>["getBulkSystemHealthStatus"]>
>["statuses"];
type CheckStatus = SystemStatuses[string]["checkStatuses"][number];

/** The status of a check in one place, as the feed shows it. */
export type RunActivityStatus = CheckStatus["status"];

/** A completed run as the live signal names it: ids and when it arrived. */
export interface CompletedRun {
  systemId: string;
  configurationId: string;
  environmentId?: string;
  receivedAt: Date;
}

const TONES: Readonly<Record<RunActivityStatus, Tone>> = {
  healthy: "success",
  degraded: "warning",
  unhealthy: "danger",
  unknown: "neutral",
};

const runKey = (run: CompletedRun): string =>
  `${run.systemId}:${run.configurationId}:${run.environmentId ?? ""}`;

/**
 * Put newly completed runs in front, newest first. A check that ran again in
 * the same place moves up instead of filling the feed: its line shows how the
 * check is doing now.
 */
export function addCompletedRuns({
  previous,
  added,
  limit,
}: {
  previous: readonly CompletedRun[];
  /** Oldest first, as they arrived. */
  added: readonly CompletedRun[];
  limit: number;
}): CompletedRun[] {
  const byKey = new Map<string, CompletedRun>();
  for (const run of [...added.toReversed(), ...previous]) {
    if (!byKey.has(runKey(run))) byKey.set(runKey(run), run);
  }
  return [...byKey.values()].slice(0, limit);
}

/** The check's status in the environment it ran in, from its newest location. */
function statusOfRun({
  check,
  run,
}: {
  check: CheckStatus;
  run: CompletedRun;
}): RunActivityStatus {
  const [newest] = check.slices
    .filter((slice) => slice.environmentId === (run.environmentId ?? null))
    .toSorted(
      (a, b) => (b.lastRunAt?.getTime() ?? 0) - (a.lastRunAt?.getTime() ?? 0),
    );
  return newest?.status ?? check.status;
}

/**
 * The feed's lines. The names and the status come from reads that return only
 * what the viewer may see, so a run they do not explain is left out.
 */
export function buildRecentActivity({
  runs,
  systemNames,
  statuses,
  environmentNames,
  limit,
}: {
  runs: readonly CompletedRun[];
  systemNames: ReadonlyMap<string, string>;
  statuses: SystemStatuses;
  environmentNames: ReadonlyMap<string, string>;
  limit: number;
}): TerminalEntry[] {
  return runs
    .flatMap((run): TerminalEntry[] => {
      const systemName = systemNames.get(run.systemId);
      const check = statuses[run.systemId]?.checkStatuses.find(
        (candidate) => candidate.configurationId === run.configurationId,
      );
      if (systemName === undefined || !check) return [];
      const status = statusOfRun({ check, run });
      return [
        {
          id: `${runKey(run)}:${run.receivedAt.getTime()}`,
          timestamp: run.receivedAt,
          content: buildRunActivityContent({
            systemName,
            configurationName: check.configurationName,
            status,
            environmentName:
              run.environmentId === undefined
                ? undefined
                : environmentNames.get(run.environmentId),
          }),
          tone: TONES[status],
        },
      ];
    })
    .slice(0, limit);
}

/**
 * Max rendered length of an inline environment name. The terminal feed shows
 * one event per line, so an unbounded env name would wrap the line and push the
 * ` → status` off on its own. Names longer than this are clipped with an
 * ellipsis so every entry stays compact and readable.
 */
const MAX_ENVIRONMENT_NAME_LENGTH = 24;

const truncateEnvironmentName = (name: string): string =>
  name.length > MAX_ENVIRONMENT_NAME_LENGTH
    ? `${name.slice(0, MAX_ENVIRONMENT_NAME_LENGTH - 1).trimEnd()}…`
    : name;

export interface BuildRunActivityContentArgs {
  systemName: string;
  configurationName: string;
  status: RunActivityStatus;
  /**
   * The environment a run was fanned out to. Omitted (or empty) for env-less
   * runs, which keep the original `system (config) -> status` format.
   */
  environmentName?: string;
}

/**
 * Build the one-line terminal-feed content for a completed health-check run.
 *
 * When the run was fanned out to an environment, the environment name is
 * surfaced inline (`system (config) @ env -> status`), matching the environment
 * label shown by the Health Checks runs table. Long env names are clipped with
 * an ellipsis so the entry stays on one terminal line. Env-less runs render
 * exactly as before so non-environment-scoped runs stay unchanged.
 */
export function buildRunActivityContent({
  systemName,
  configurationName,
  status,
  environmentName,
}: BuildRunActivityContentArgs): string {
  const base = `${systemName} (${configurationName})`;
  const scope = environmentName
    ? `${base} @ ${truncateEnvironmentName(environmentName)}`
    : base;
  return `${scope} → ${status === "unknown" ? "no data" : status}`;
}
