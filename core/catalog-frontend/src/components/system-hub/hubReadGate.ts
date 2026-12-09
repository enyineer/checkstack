import { accessApiRef, useApi } from "@checkstack/frontend-api";
import {
  qualifyResourceType,
  type AccessRule,
  type ResourceType,
} from "@checkstack/common";

/**
 * The qualified resource type a read rule's team grants are keyed on (the same
 * `pluginId.resource` the backend writes grants under).
 */
export function readRuleObjectType({
  rule,
}: {
  rule: AccessRule;
}): ResourceType {
  // The RLAC keying rule (rlac.md): grants are keyed on the access rule's own
  // `pluginId.resource`, which is by construction the plugin's exported
  // ResourceType constant. The hub only holds the rule, not that constant.
  return qualifyResourceType(rule.pluginId, rule.resource) as ResourceType;
}

/**
 * Team-aware coarse read gate for one hub tab, card or section.
 *
 * The hub's system-scoped reads are authorized per SYSTEM (and the page is only
 * reachable for a readable system), so a caller who reaches the feature through
 * a TEAM (a grant on its resource type) must see the tab just like a holder of
 * the global rule. A bare `useAccess(rule)` only honours the global rule and
 * hid those tabs.
 */
export function useHubReadAccess({ rule }: { rule: AccessRule }): {
  allowed: boolean;
  loading: boolean;
} {
  const accessApi = useApi(accessApiRef);
  return accessApi.useCanAccessType({
    accessRule: rule,
    objectType: readRuleObjectType({ rule }),
  });
}
