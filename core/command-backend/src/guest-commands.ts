import { isRuleGranted } from "@checkstack/common";

/**
 * Default deny for guests: a COMMAND reaches a visitor who is not signed in only
 * when it declares `requiredAccessRules` and the Anonymous role holds every one
 * (or `*`). A command without rules usually leads to a page that needs an
 * account (personal settings) or data the guest may not read, so it is hidden.
 * Entity and setting results are untouched: providers and settings gates
 * already filter those per item. Pure.
 */
export function filterGuestCommands<
  T extends { type: string; requiredAccessRules?: string[] },
>({
  items,
  anonymousRules,
}: {
  items: T[];
  anonymousRules: readonly string[];
}): T[] {
  return items.filter((item) => {
    if (item.type !== "command") return true;
    const rules = item.requiredAccessRules ?? [];
    if (rules.length === 0) return false;
    return rules.every((rule) =>
      isRuleGranted({ granted: anonymousRules, rule }),
    );
  });
}
