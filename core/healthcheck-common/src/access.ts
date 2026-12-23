import { defineAccessRule, defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Health check configurations: a team-scopable resource.
 *
 * IMPORTANT: its noun is `"healthcheck"`, so team grants are keyed on
 * `healthcheck.healthcheck` (NOT `healthcheck.configuration`) and the stored
 * rule ids are `healthcheck.healthcheck.read|operate|manage`. Both are persisted
 * in databases (rule ids, grant rows): never rename the noun without a
 * migration that rewrites them. See `.claude/rules/rlac.md`.
 *
 * Three levels: `read` (see configuration payloads), `operate` (pause and
 * resume an existing check) and `manage` (create, change, delete, test
 * collector scripts). `manage` implies `operate`, which implies `read`.
 * `status` (below) is a SEPARATE, lower-sensitivity rule: names, status,
 * counts and assignment of checks, which is all a system page shows.
 *
 * The `manage` level (globally, or via a team grant on a configuration) also
 * authorizes DETAILED RUN HISTORY - run payloads may expose sensitive data,
 * so they are managers-only. The former standalone `healthcheck.details`
 * read rule was removed: it created a three-way gate drift (route vs page vs
 * procedure) and could not be satisfied by team-scoped managers at all.
 */
export const healthCheckResource = defineResource({
  plugin: pluginMetadata,
  id: "healthcheck",
    label: "Health check",
    labelPlural: "Health checks",
    levels: {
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
  });

/**
 * Status-only access for viewing health check status. Anonymous visitors get it
 * only when an admin adds it to the Anonymous role. Bulk endpoints use the same
 * rule with an instanceAccess override at the contract level.
 */
export const healthCheckStatusRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "healthcheck.status",
  level: "read",
  description: "View Health Check Status",
  label: "Health check status",
  labelPlural: "Health check statuses",
});

/** Rules by name, for `proc({ access: [...] })`. */
export const healthCheckAccess = {
  status: healthCheckStatusRule,
  configuration: healthCheckResource.rules,
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const healthCheckResourceTypes = {
  configuration: healthCheckResource.type,
};
