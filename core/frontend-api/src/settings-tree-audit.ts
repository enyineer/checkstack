import { IaNodes, type IaNodeId } from "@checkstack/common";
import { auditChangeLevelGate } from "@checkstack/common/host";
import { buildIaTree, iaTrail } from "./ia-tree";
import type { FrontendPlugin } from "./plugin";
import { resolveAppRoute } from "./plugin-registry";
import { resolvePluginRoutes } from "./resolve-plugin-routes";

/**
 * "Settings show only what you can change", applied to the IA TREE.
 *
 * `auditSettingsChangeGates` (common) checks the gates a settings descriptor
 * declares. It cannot see a route of another plugin that is PLACED under a
 * settings page (`ia: { parentRoute: <settings route> }`): such a route is
 * reachable by its own gate, and every visitor gets the settings trail in the
 * breadcrumbs, the sidebar highlight and the palette. A read-gated page there
 * shows Settings > Organization > ... to a read-only caller, which is exactly
 * what a viewer saw on a stream detail page placed under Settings >
 * Organization > Telemetry.
 *
 * This audit resolves every route of every plugin (declared, and synthesized
 * from settings descriptors), builds the IA tree and requires that each route
 * whose trail passes through the Organization or Platform settings section
 * has a change-level gate (`auditChangeLevelGate`). Personal settings are
 * exempt. Pure: runs on synthetic plugins in a unit test and on the real
 * plugins in `bun run check:manage-capabilities`.
 */

/** The settings sections that may show only what the caller can change. */
const CHANGE_ONLY_NODES: ReadonlySet<IaNodeId> = new Set([
  IaNodes.settingsOrganization,
  IaNodes.settingsPlatform,
]);

/** A route under Organization/Platform settings that a reader can reach. */
export interface SettingsTreeRouteGap {
  pluginId: string;
  routeId: string;
  path: string;
  message: string;
}

export function auditSettingsTreeRoutes({
  plugins,
}: {
  plugins: readonly FrontendPlugin[];
}): SettingsTreeRouteGap[] {
  const routes = plugins.flatMap((plugin) =>
    resolvePluginRoutes({ plugin, plugins }).map((route) =>
      resolveAppRoute(route),
    ),
  );
  const tree = buildIaTree({ routes });
  const gaps: SettingsTreeRouteGap[] = [];
  for (const route of routes) {
    const trail = iaTrail({ tree, routeId: route.id });
    const node = trail.find(
      (item) => item.kind === "node" && CHANGE_ONLY_NODES.has(item.id),
    );
    if (node === undefined) continue;
    const where = trail.map((item) => item.id).join(" > ");
    for (const problem of auditChangeLevelGate({ gate: route.gate })) {
      gaps.push({
        pluginId: route.pluginId,
        routeId: route.id,
        path: route.path,
        message: `route "${route.id}" (${route.path}) sits under ${where} but is ${problem}, so a read-only caller gets that settings trail. Place it outside Organization/Platform settings (e.g. under the explore or landing page readers use) or gate it on the change it makes.`,
      });
    }
  }
  return gaps;
}
