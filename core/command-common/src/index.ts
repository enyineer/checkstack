import { createClientDefinition, isRuleGranted } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { commandContract } from "./rpc-contract";

export { pluginMetadata } from "./plugin-metadata";
export * from "./rpc-contract";
export { commandMessages, COMMAND_CATEGORY } from "./messages";

/**
 * Client definition for type-safe forPlugin usage.
 * Use: `const client = rpcApi.forPlugin(CommandApi);`
 */
export const CommandApi = createClientDefinition(
  commandContract,
  pluginMetadata,
);

// =============================================================================
// ACCESS RULE UTILITIES (shared between frontend and backend)
// =============================================================================

/**
 * Filter items by what the caller may actually do.
 *
 * An item is visible when it declares no `requiredAccessRules`, when the caller
 * holds the wildcard `*`, when the caller holds EVERY required global rule, OR -
 * crucially - when the item declares a `manageCapability` whose type the caller
 * can manage through a TEAM grant.
 *
 * That last arm is why this is not a plain global-rule check: a team-scoped user
 * (e.g. a team with a create-capability grant for `incident.incident`) holds no
 * global `incident.incident.manage` rule, so a global-only filter hid "Create
 * Incident" from exactly the people allowed to run it. This mirrors the
 * `manageCapability` gate routes/nav already use (see `.claude/rules/rlac.md`).
 *
 * `manageableTypes` is the set of qualified resource types the caller can
 * create/manage via a team grant; pass an empty set to reduce to pure global-rule
 * gating.
 */
export function filterByAccessRules<
  T extends {
    requiredAccessRules?: string[];
    manageCapability?: { objectType: string; parentType?: string };
  },
>({
  items,
  userAccessRules,
  manageableTypes = new Set(),
}: {
  items: T[];
  userAccessRules: string[];
  manageableTypes?: ReadonlySet<string>;
}): T[] {
  // Wildcard access rule means access to everything
  const hasWildcard = userAccessRules.includes("*");

  return items.filter((item) => {
    // No access rules required - always visible
    if (!item.requiredAccessRules || item.requiredAccessRules.length === 0) {
      return true;
    }
    // Wildcard user can see everything
    if (hasWildcard) {
      return true;
    }
    // Global path: the caller holds every required rule outright.
    if (
      item.requiredAccessRules.every((rule) =>
        isRuleGranted({ granted: userAccessRules, rule }),
      )
    ) {
      return true;
    }
    // Team path: a grant on the declared type (or its parent) authorizes it.
    const capability = item.manageCapability;
    if (!capability) return false;
    return (
      manageableTypes.has(capability.objectType) ||
      (capability.parentType !== undefined &&
        manageableTypes.has(capability.parentType))
    );
  });
}
