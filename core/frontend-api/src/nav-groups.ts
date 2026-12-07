import { IaNodes, type IaNodeId } from "@checkstack/common";

/**
 * The pre-IA sidebar sections.
 *
 * @deprecated Sidebar placement now comes from the route's IA (`RouteSpec.ia`
 * in the plugin's `*-common` routes, see `@checkstack/common`'s `IaNodes`).
 * `NavPresentation` no longer has a `group`. Kept for one minor release so a
 * third-party plugin built against the old API still compiles; the registry
 * maps a leftover `nav.group` to an IA node with {@link legacyNavGroupToIaNode}.
 */
export const NavGroups = {
  monitoring: "Monitoring",
  response: "Response",
  telemetry: "Telemetry",
  automation: "Automation & AI",
  settings: "Settings",
  platform: "Platform",
  developer: "Developer",
} as const;

/** @deprecated See {@link NavGroups}. */
export type NavGroupName = (typeof NavGroups)[keyof typeof NavGroups];

const LEGACY_GROUP_TO_NODE: Readonly<Record<string, IaNodeId>> = {
  [NavGroups.monitoring]: IaNodes.monitors,
  [NavGroups.response]: IaNodes.incidents,
  [NavGroups.telemetry]: IaNodes.explore,
  [NavGroups.automation]: IaNodes.automations,
  [NavGroups.settings]: IaNodes.settingsOrganization,
  [NavGroups.platform]: IaNodes.settingsPlatform,
  [NavGroups.developer]: IaNodes.settingsPlatform,
};

/**
 * The IA node a removed `nav.group` value maps to. Unknown (custom) groups land
 * in Settings > Platform, where third-party admin pages usually belong.
 */
export function legacyNavGroupToIaNode(group: string): IaNodeId {
  return LEGACY_GROUP_TO_NODE[group] ?? IaNodes.settingsPlatform;
}
