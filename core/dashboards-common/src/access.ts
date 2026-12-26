import { defineAccessRule, defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/** Dashboards: a team-scopable resource (grants key on `dashboards.dashboard`). */
export const dashboardsResource = defineResource({
  plugin: pluginMetadata,
  id: "dashboard",
  label: "Dashboard",
  labelPlural: "Dashboards",
  levels: {
    read: { description: "View system dashboards" },
    manage: { description: "Create, edit, and delete system dashboards" },
  },
});

/**
 * The organization's default Home pins (the dashboards everyone sees on Home
 * unless they pinned their own). A different noun than `dashboard`: changing
 * what every user sees on Home is a settings decision (admin), not dashboard
 * building (edit). Global-only.
 */
export const dashboardsHomeRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "home", label: "Home dashboard", labelPlural: "Home dashboards",
  level: "manage",
  description: "Pin dashboards to Home for everyone",
});

/**
 * Gates the anonymous read of dashboards published as `public`. Granted to
 * the anonymous role by default; revoke it there to switch off public
 * dashboards platform-wide. Per-dashboard visibility is enforced in the
 * handler on top of this.
 */
export const dashboardsPublishedRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "published", label: "Published dashboard", labelPlural: "Published dashboards",
  level: "read",
  description: "View public dashboards without signing in",
  isPublic: true,
});

/** Rules by name, for `proc({ access: [...] })`. */
export const dashboardsAccess = {
  dashboard: dashboardsResource.rules,
  home: dashboardsHomeRule,
  published: dashboardsPublishedRule,
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const dashboardsResourceTypes = {
  dashboard: dashboardsResource.type,
};
