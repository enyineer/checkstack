import {
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  createAlertTypeFactory,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { catalogGroupTarget, catalogSystemTarget } from "@checkstack/catalog-common";
import { pluginMetadata } from "./plugin-metadata";
import { healthcheckRoutes } from "./routes";
import { resolveRoute } from "@checkstack/common";

/**
 * Collapse key for system-health transition notifications driven by health
 * checks. Frontend merges health-state changes (degraded → unhealthy →
 * healthy) for the same system into a single card.
 */
export const systemHealthCollapseKey = createCollapseKeyBuilder(
  pluginMetadata,
  "system-health",
);

/**
 * Collapse key of one health-check PROBLEM: every message of one problem
 * (opened, escalated, flapping, recovered) merges into one card and one
 * external-channel thread.
 */
export const healthProblemCollapseKey = createCollapseKeyBuilder(
  pluginMetadata,
  "check-problem",
);

/**
 * Builder for the `healthcheck.healthcheck` notification subject kind. Used to
 * name the failing check(s) that drove a system-health transition alongside
 * the `catalog.system` subject, so subscribers see WHICH check triggered the
 * alert, not just which system. The local kind matches the access-rule
 * resource noun (`resourceType(pluginMetadata, "healthcheck")`).
 */
export const createHealthcheckSubject = createSubjectKindBuilder(
  pluginMetadata,
  "healthcheck",
);

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

/**
 * A health check people can follow on its own page. A per-check notification
 * names the system it ran against as the check's parent, so following the
 * system (or its group) covers it, and following the check covers it on every
 * system.
 */
export const healthCheckTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "check",
  resourceKind: "health-check",
  keyOf: ({ configurationId }: { configurationId: string; name: string }) => configurationId,
  labelOf: ({ name }: { configurationId: string; name: string }) => name,
  parents: { targetTypeId: catalogSystemTarget.targetTypeId },
  linkOf: (configId) => resolveRoute(healthcheckRoutes.routes.edit, { configId }),
});

export const healthStatusAlertType = defineAlertType({
  localId: "health",
  // A group is a subject only for a message to a whole group (the AI tool).
  about: [catalogSystemTarget, catalogGroupTarget, healthCheckTarget],
  display: {
    title: "Health status",
    description: "A system or health check turning unhealthy, degraded or healthy again.",
    iconName: "HeartPulse",
  },
  replacesSpecLocalIds: ["system", "group"],
});

