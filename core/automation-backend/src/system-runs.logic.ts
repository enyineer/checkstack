import type {
  SystemAutomationRun,
  SystemAutomationRuns,
} from "@checkstack/automation-common";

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
