import { access, accessPair, resourceType } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Plugin-qualified resource type ids. Team grants on dashboards are keyed on
 * `dashboards.dashboard`, which MUST equal the access pair's resource noun.
 */
export const dashboardsResourceTypes = {
  dashboard: resourceType(pluginMetadata, "dashboard"),
};

export const dashboardsAccess = {
  dashboard: accessPair(
    "dashboard",
    {
      read: {
        description: "View system dashboards",
        isDefault: true,
      },
      manage: {
        description: "Create, edit, and delete system dashboards",
      },
    },
    { pluginId: pluginMetadata.pluginId, label: "Dashboard" },
  ),
  /**
   * The organization-wide home dashboard (everyone's start page unless they pick
   * their own). A different noun than `dashboard`: changing what every user sees
   * on Home is a settings decision (admin), not dashboard building (edit).
   * Global-only.
   */
  home: access(
    "home",
    "manage",
    "Set the organization-wide home dashboard",
    { pluginId: pluginMetadata.pluginId },
  ),
  /**
   * Gates the anonymous read of dashboards published as `public`. Granted to
   * the anonymous role by default; revoke it there to switch off public
   * dashboards platform-wide. Per-dashboard visibility is enforced in the
   * handler on top of this.
   */
  published: access("published", "read", "View public dashboards without signing in", {
    pluginId: pluginMetadata.pluginId,
    isDefault: true,
    isPublic: true,
  }),
};

export const dashboardsAccessRules = [
  dashboardsAccess.dashboard.read,
  dashboardsAccess.dashboard.manage,
  dashboardsAccess.home,
  dashboardsAccess.published,
];
