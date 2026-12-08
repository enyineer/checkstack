import type {
  SystemAutomationRun,
  SystemAutomationRuns,
} from "@checkstack/automation-common";

/** Hard cap on run rows scanned while filling one readable page. */
export const SYSTEM_RUNS_MAX_SCANNED = 2000;

/** Smallest batch size used when scanning for readable runs. */
const MIN_BATCH_SIZE = 50;

/**
 * Collect up to `limit` runs (newest first, as `fetchBatch` returns them) whose
 * PARENT automation the caller may read.
 *
 * The `listKey: "automations"` post-filter of `listRunsForSystem` is keyed on
 * the automation id, so a SQL `LIMIT` before it would leave a team-scoped
 * caller with fewer than `limit` runs while more readable runs exist further
 * down. This scans in batches, asks `filterReadableAutomationIds` once per
 * batch for the batch's distinct automation ids, and stops at `limit`, a short
 * batch (source exhausted) or `maxScanned` rows. It only ever narrows: the
 * platform post-filter still runs on the final output.
 *
 * Without a filter (no listKey hook, e.g. a service caller or a test) every
 * run is accepted.
 */
export async function collectReadableSystemRuns<
  TRun extends { automationId: string },
>({
  limit,
  fetchBatch,
  filterReadableAutomationIds,
  maxScanned = SYSTEM_RUNS_MAX_SCANNED,
}: {
  limit: number;
  fetchBatch: (params: { offset: number; size: number }) => Promise<TRun[]>;
  filterReadableAutomationIds?: (params: { ids: string[] }) => Promise<string[]>;
  maxScanned?: number;
}): Promise<TRun[]> {
  if (limit <= 0) return [];
  const size = Math.max(limit, MIN_BATCH_SIZE);
  const readable: TRun[] = [];
  /** Verdicts already resolved, so a repeated automation is asked once. */
  const verdicts = new Map<string, boolean>();
  let offset = 0;

  while (readable.length < limit && offset < maxScanned) {
    const batchSize = Math.min(size, maxScanned - offset);
    const batch = await fetchBatch({ offset, size: batchSize });
    if (batch.length > 0) {
      const unknown = [
        ...new Set(
          batch
            .map((run) => run.automationId)
            .filter((id) => !verdicts.has(id)),
        ),
      ];
      if (unknown.length > 0) {
        const allowed = filterReadableAutomationIds
          ? new Set(await filterReadableAutomationIds({ ids: unknown }))
          : new Set(unknown);
        for (const id of unknown) verdicts.set(id, allowed.has(id));
      }
      for (const run of batch) {
        if (verdicts.get(run.automationId)) {
          readable.push(run);
          if (readable.length >= limit) break;
        }
      }
    }
    if (batch.length < batchSize) break;
    offset += batch.length;
  }
  return readable;
}

/**
 * Group runs (newest first) by their automation. Groups are ordered by their
 * newest run; runs keep their order. Runs of an automation missing from
 * `automations` (deleted meanwhile) are dropped.
 */
export function groupRunsByAutomation({
  runs,
  automations,
}: {
  runs: SystemAutomationRun[];
  automations: Array<{ id: string; name: string; enabled: boolean }>;
}): SystemAutomationRuns {
  const byId = new Map(automations.map((a) => [a.id, a]));
  const groups = new Map<
    string,
    SystemAutomationRuns["automations"][number]
  >();
  for (const run of runs) {
    const automation = byId.get(run.automationId);
    if (!automation) continue;
    let group = groups.get(automation.id);
    if (!group) {
      group = {
        id: automation.id,
        name: automation.name,
        enabled: automation.enabled,
        runs: [],
      };
      groups.set(automation.id, group);
    }
    group.runs.push(run);
  }
  return { automations: [...groups.values()] };
}
