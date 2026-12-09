import { isAccessRuleSatisfied, type AccessRule } from "@checkstack/common";
import type { ManageCapability, NavVisibilityContext } from "./plugin";

/** The gate fields of a nav entry. */
export interface NavGate {
  accessRule?: AccessRule;
  manageCapability?: ManageCapability;
  isVisible?: (context: NavVisibilityContext) => boolean;
}

/**
 * Whether the current user may see a nav entry (sidebar, settings nav,
 * palette page index - one function so they never disagree). Visible when:
 *  - its `accessRule` is satisfied (or absent), OR its `manageCapability`'s
 *    `objectType` / `parentType` is in `manageableTypes` (a team grant); AND
 *  - its `isVisible` predicate (if any) returns true.
 *
 * Guests (not signed in) are default deny: an entry with neither an
 * `accessRule` nor an `isVisible` predicate needs an account (profile,
 * appearance, personal settings) and is hidden from them. A guest sees an entry
 * only when the Anonymous role holds its rule, or its predicate allows guests.
 */
export function isNavEntryVisible({
  nav,
  accessRules,
  isAuthenticated,
  isInAnyTeam = false,
  managesAnyTeam = false,
  manageableTypes = new Set<string>(),
}: {
  nav: NavGate;
  accessRules: string[];
  isAuthenticated: boolean;
  isInAnyTeam?: boolean;
  /** The user manages at least one team. */
  managesAnyTeam?: boolean;
  /** Resource types the user can create/manage via a team grant. */
  manageableTypes?: ReadonlySet<string>;
}): boolean {
  if (
    !isAuthenticated &&
    nav.accessRule === undefined &&
    nav.isVisible === undefined
  ) {
    return false;
  }
  const globalOk =
    nav.accessRule === undefined ||
    isAccessRuleSatisfied(accessRules, nav.accessRule);
  const cap = nav.manageCapability;
  const capOk =
    cap !== undefined &&
    (manageableTypes.has(cap.objectType) ||
      (cap.parentType !== undefined && manageableTypes.has(cap.parentType)));
  if (!globalOk && !capOk) return false;
  if (
    nav.isVisible !== undefined &&
    !nav.isVisible({
      accessRules,
      isAuthenticated,
      isInAnyTeam,
      managesAnyTeam,
    })
  ) {
    return false;
  }
  return true;
}
