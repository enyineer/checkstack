import { isRuleGranted } from "@checkstack/common";

/**
 * Is `ruleId` (a qualified `<plugin>.<rule>` id, as issues carry it) covered by
 * `granted`? Delegates to the shared `isRuleGranted`: `*` grants everything and a
 * higher level of the same resource implies the lower ones.
 */
export function isQualifiedRuleGranted({
  granted,
  ruleId,
}: {
  granted: readonly string[];
  ruleId: string;
}): boolean {
  return isRuleGranted({ granted, rule: ruleId });
}
