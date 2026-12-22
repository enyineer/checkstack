import type { AccessRule } from "./access-utils";

/**
 * An access rule as a test names it: the rule itself (`widgetAccess.read`), its
 * qualified id, or `"*"` for every rule.
 */
export type TestRule = AccessRule | string;

/** `<pluginId>.<resource>.<level>`; the levels and resources hold no dot. */
const QUALIFIED = /^[^.]+(?:\.[^.]+){2,}$/;

/**
 * The qualified rule ids a test principal or persona holds.
 *
 * Throws on a string that is not a qualified id. `rule.id` ("item.read") is the
 * usual one: it compiles, no check ever compares it, and the test then sees a
 * user without the rule and passes or fails for the wrong reason.
 */
export function testRuleIds({
  rules,
}: {
  rules: readonly TestRule[];
}): string[] {
  return rules.map((rule) => {
    if (typeof rule !== "string") return rule.qualifiedId;
    if (rule === "*" || QUALIFIED.test(rule)) return rule;
    throw new Error(
      `"${rule}" is not a qualified access rule id (<pluginId>.<resource>.<level>), so it grants nothing. Pass the rule itself, for example rules: [widgetAccess.read].`,
    );
  });
}
