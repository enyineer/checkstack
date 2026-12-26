import { isAccessRuleSatisfied } from "@checkstack/common";
import type { SignalAccessRule } from "@checkstack/signal-common";

/**
 * Whether a broadcast may be relayed to ANONYMOUS sockets.
 *
 * Default deny: a signal reaches anonymous visitors only when it declares the
 * rule a reader needs (`createSignal({ accessRule })`) AND the Anonymous role
 * holds that rule (or the matching manage rule). A signal that declares no rule
 * may carry anything (names, ids, results) and never reaches them. Signed-in
 * sockets are not filtered here.
 */
export function shouldRelayToAnonymous({
  accessRule,
  anonymousRules,
}: {
  accessRule: SignalAccessRule | undefined;
  anonymousRules: readonly string[];
}): boolean {
  if (!accessRule) return false;
  return isAccessRuleSatisfied(anonymousRules, accessRule);
}
