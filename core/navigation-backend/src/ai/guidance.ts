import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to use the user's Starred and Recent items. Contributed through
 * `aiGuidanceExtensionPoint`, so it reaches the system prompt / MCP
 * instructions only for a principal who can use one of the listed tools.
 */
export const STARRING_INSTRUCTION =
  'When the user says "my systems", "my favorites" or "the things I starred", ' +
  "read {{tool:navigation.listStarred}} first instead of guessing from names. " +
  "An item whose target kind is resource carries a qualified resourceType " +
  "(for example catalog.system) and a resourceId: pass that id to the owning " +
  "plugin's tools (for example {{tool:catalog.getSystem}} for a " +
  "catalog.system). A page item names a routeId instead. Items of a resource " +
  "that was deleted are left out. {{tool:navigation.listRecent}} shows what " +
  "the user opened recently, newest first; it is recorded by the app as the " +
  "user navigates, so treat it as read-only context. Star or unstar only when " +
  "the user asks, with {{tool:navigation.star}} (target plus a short label) " +
  "and {{tool:navigation.unstar}} (the item key from the list).";

/** Guidance sections the navigation plugin contributes. */
export function buildNavigationGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "starring",
      label: "Starred and recent items",
      body: STARRING_INSTRUCTION,
      tools: [
        "navigation.listStarred",
        "navigation.listRecent",
        "navigation.star",
      ],
    },
  ];
}
