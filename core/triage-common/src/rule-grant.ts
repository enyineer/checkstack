/**
 * Is `ruleId` (a qualified `<plugin>.<rule>` id, as issues carry it) covered by
 * `granted`? `*` grants everything, and a `.read` rule is also satisfied by its
 * `.manage` sibling, mirroring `isAccessRuleSatisfied`.
 */
export function isQualifiedRuleGranted({
  granted,
  ruleId,
}: {
  granted: readonly string[];
  ruleId: string;
}): boolean {
  if (granted.includes("*") || granted.includes(ruleId)) return true;
  if (ruleId.endsWith(".read")) {
    return granted.includes(`${ruleId.slice(0, -".read".length)}.manage`);
  }
  return false;
}
