import { access, accessPair, resourceType } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Plugin-qualified resource type ids for the health check plugin's resources.
 * Reference these (never a raw string) at capability call sites so a typo fails
 * typecheck.
 *
 * IMPORTANT: the configuration resource's team grants are keyed on
 * `"healthcheck.healthcheck"`, NOT `"healthcheck.configuration"`. The keying is
 * derived by the RPC middleware from the ACCESS RULE's `resource`
 * (`qualifyResourceType(pluginId, rule.resource)`), and the configuration rule is
 * declared as `accessPair("healthcheck", ...)` below (resource `"healthcheck"`),
 * so the qualified grant type is `healthcheck.healthcheck`. This constant MUST
 * match that key, or the frontend capability gate (`useCanAccessType` /
 * `manageCapability`) and the Teams grant-name resolver would look up a type the
 * backend never writes, and a team-scoped health-check manager would silently see
 * no management surface. Do NOT "tidy" this to `"configuration"` without a
 * migration that renames the stored `healthcheck.healthcheck.*` rule ids AND
 * re-keys existing grants. See `.claude/rules/rlac.md`.
 */
export const healthCheckResourceTypes = {
  configuration: resourceType(pluginMetadata, "healthcheck"),
};

/**
 * Access rules for the Health Check plugin.
 */
export const healthCheckAccess = {
  /**
   * Status-only access for viewing health check status.
   * Enabled by default for authenticated users. Anonymous visitors get it only
   * when an admin adds it to the Anonymous role.
   * Uses system-level instance access for team-based filtering.
   *
   * Bulk endpoints should use the same access rule with instanceAccess
   * override at the contract level.
   */
  status: access("healthcheck.status", "read", "View Health Check Status", {
    isDefault: true,
    pluginId: pluginMetadata.pluginId,
    label: "Health check",
  }),

  /**
   * Configuration access for viewing and managing health check configurations.
   *
   * Three levels: `read` (see configuration payloads), `operate` (pause and
   * resume an existing check) and `manage` (create, change, delete, test
   * collector scripts). `manage` implies `operate`, which implies `read`.
   * `status` (above) is a SEPARATE, lower-sensitivity rule: names, status,
   * counts and assignment of checks, which is all a system page shows.
   *
   * The `manage` level (globally, or via a team grant on a configuration) also
   * authorizes DETAILED RUN HISTORY - run payloads may expose sensitive data,
   * so they are managers-only. The former standalone `healthcheck.details`
   * read rule was removed: it created a three-way gate drift (route vs page vs
   * procedure) and could not be satisfied by team-scoped managers at all.
   */
  configuration: accessPair(
    "healthcheck",
    {
      read: { description: "Read health check configurations" },
      operate: {
        description:
          "Pause and resume health checks (acts on an existing check without changing its configuration)",
      },
      manage: {
        description:
          "Full management of Health Check Configurations, including detailed run history (Warning: run data may expose sensitive details, depending on the health check strategy)",
      },
    },
    { pluginId: pluginMetadata.pluginId },
  ),
};

/**
 * All access rules for registration with the plugin system.
 */
export const healthCheckAccessRules = [
  healthCheckAccess.status,
  healthCheckAccess.configuration.read,
  healthCheckAccess.configuration.operate,
  healthCheckAccess.configuration.manage,
];
