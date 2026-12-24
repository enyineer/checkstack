import { defineCapabilities } from "@checkstack/common";
import { dashboardsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { catalogCapabilities } from "@checkstack/catalog-common";

/**
 * Dashboard capabilities: what an admin grants.
 *
 * - `viewPublished` (view, public-safe): open a dashboard published as `public`
 *   without signing in. Revoke it from the Anonymous role to switch public
 *   dashboards off. The panels of such a dashboard are queried through each
 *   data source's own plugin as the visitor, so they stay empty unless the
 *   Anonymous role also holds what those data sources need (the dashboard
 *   editor warns about it, see `findPublicAccessGaps`).
 * - `view` (view): open the dashboards a team, role or visibility lets you see.
 *   Not public-safe: the signed-in list and the per-dashboard visibility
 *   (team, signed-in, roles) are enforced on top.
 * - `build` (edit): create, edit and delete dashboards (team-scopable).
 * - `setHome` (admin): pin dashboards to Home for everyone (the default pins
 *   of users without their own). Personal pins (`setMyHomePins`,
 *   `resetMyHomePins`) need no rule: any signed-in user may pin dashboards
 *   they can already view.
 */
export const dashboardsCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewPublished: {
      title: "View public dashboards",
      description:
        "Open dashboards that are published publicly, without signing in.",
      level: "view",
      rules: [dashboardsAccess.published],
      requires: [catalogCapabilities.viewSystems.ref],
      publicSafe: true,
    },
    view: {
      title: "View dashboards",
      description:
        "Open dashboards shared with you, your role or all signed-in users.",
      level: "view",
      rules: [dashboardsAccess.dashboard.read],
      requires: [catalogCapabilities.viewSystems.ref],
      scopedBy: { type: "catalog.system", via: "systemId" },
    },
    build: {
      title: "Manage dashboards",
      description:
        "Create, edit and delete dashboards and choose who can see them.",
      level: "edit",
      rules: [dashboardsAccess.dashboard.manage],
      requires: ["view"],
      scopedBy: { type: "catalog.system", via: "systemId" },
    },
    setHome: {
      title: "Pin dashboards for everyone",
      description:
        "Choose the dashboards everyone sees on Home unless they pinned their own.",
      level: "admin",
      rules: [dashboardsAccess.home],
      requires: ["build"],
    },
  },
});
