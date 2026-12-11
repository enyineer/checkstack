import type { ProblemGate } from "@checkstack/problems-common";
import { gateRequirements } from "./facts";

/**
 * Boot guard: every registered kind's (and link type's) gate must name access
 * rules and resource types that exist on this instance. A gate on a rule
 * nobody registered would silently hide (or, for a typo'd type, never scope)
 * the kind's problems.
 */
export function findGateProblems({
  gates,
  registeredRuleIds,
  registeredResourceTypes,
}: {
  gates: ReadonlyArray<{ id: string; gate: ProblemGate }>;
  registeredRuleIds: ReadonlySet<string>;
  registeredResourceTypes: ReadonlySet<string>;
}): string[] {
  const problems: string[] = [];
  for (const { id, gate } of gates) {
    const { ruleIds, resourceTypes } = gateRequirements({ gates: [gate] });
    for (const ruleId of ruleIds) {
      if (!registeredRuleIds.has(ruleId)) {
        problems.push(`${id}: gate rule ${ruleId} is not a registered access rule`);
      }
    }
    for (const type of resourceTypes) {
      if (!registeredResourceTypes.has(type)) {
        problems.push(`${id}: gate resource type ${type} is not a team-scoped resource type`);
      }
    }
  }
  return problems;
}
