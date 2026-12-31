import {
  auditGateCapabilities,
  routeFullPath,
  type GateCapabilityGap,
} from "@checkstack/common/host";
import type { FrontendPlugin } from "./plugin";
import { resolvePluginRoutes } from "./resolve-plugin-routes";

/**
 * Frontend/backend RLAC drift guard (registry assertion).
 *
 * The `Gate` type already makes the old drift classes unrepresentable: a route
 * has ONE gate (its sidebar entry cannot disagree), and a `{ procedure }`
 * clause derives the team capability from the contract, so there is no
 * hand-written `objectType` to get wrong. What the type cannot know is which
 * resource types the BACKEND team-scopes. This audit asserts, for every
 * route (declared or synthesized from a settings descriptor), that a
 * `{ anyRule }` clause naming a team-scopable `manage` rule is accompanied by a
 * procedure clause covering the same type; otherwise a team-scoped manager
 * (a team grant, no global rule) never sees the surface.
 *
 * Pure (no React, no I/O) so it runs on synthetic input in a unit test AND in
 * the CI script over the real plugins + contracts
 * (`bun run check:manage-capabilities`).
 */

/** A route whose gate misses the team capability of a team-scopable manage rule. */
export interface CapabilityGap extends GateCapabilityGap {
  pluginId: string;
  routePath: string;
}

/**
 * Audit every registered plugin's routes against the set of backend
 * team-scopable resource types. Returns all gaps found (empty = clean).
 */
export function auditManageCapabilities({
  plugins,
  teamScopableTypes,
}: {
  plugins: readonly FrontendPlugin[];
  teamScopableTypes: ReadonlySet<string>;
}): CapabilityGap[] {
  const gaps: CapabilityGap[] = [];
  for (const plugin of plugins) {
    for (const route of resolvePluginRoutes({ plugin, plugins })) {
      const routePath = routeFullPath(route.route);
      for (const gap of auditGateCapabilities({
        gate: route.gate,
        teamScopableTypes,
        where: `route "${routePath}"`,
      })) {
        gaps.push({ ...gap, pluginId: plugin.metadata.pluginId, routePath });
      }
    }
  }
  return gaps;
}
