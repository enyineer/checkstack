import { defineCapabilities } from "@checkstack/common";
import { catalogCapabilities, catalogResourceTypes } from "@checkstack/catalog-common";

import { healthCheckAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Health check capabilities.
 *
 * Data sensitivity splits reading in two: "View health status" is what a system
 * page shows (check names, status, counts, assignment) and may be public (view
 * level, in the Viewer preset); "View health check configuration" exposes
 * configuration payloads (hosts, commands, thresholds) and is for signed-in
 * staff only (operate level, so Responder and above, not Viewer).
 */
export const healthcheckCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewStatus: {
      title: "View health status",
      description:
        "See the current health of systems: check names, status, assignment and run statistics.",
      level: "view",
      rules: [healthCheckAccess.status],
      requires: [catalogCapabilities.viewSystems.ref],
      publicSafe: true,
      scopedBy: { type: catalogResourceTypes.system, via: "systemId" },
    },
    viewConfigurations: {
      title: "View health check configuration",
      description:
        "Open health checks and read how they are configured, including anomaly detection settings.",
      // Operate level on purpose, not view: configuration payloads (hosts,
      // commands, thresholds) are more sensitive than status, so the Viewer
      // preset keeps today's default (status only) and a Responder, who needs the
      // list to pause and resume checks, gets it.
      level: "operate",
      rules: [healthCheckAccess.configuration.read],
      requires: ["viewStatus"],
    },
    operateChecks: {
      title: "Pause and resume health checks",
      description:
        "Pause a health check and resume it again without changing its configuration.",
      level: "operate",
      rules: [healthCheckAccess.configuration.operate],
      requires: ["viewConfigurations"],
      scopedBy: { type: catalogResourceTypes.system, via: "systemIds" },
    },
    build: {
      title: "Manage health checks",
      description:
        "Create, change and delete health checks, assign them to systems, test collector scripts and read detailed run history.",
      level: "edit",
      rules: [healthCheckAccess.configuration.manage],
      requires: ["operateChecks"],
      scopedBy: { type: catalogResourceTypes.system, via: "systemIds" },
    },
  },
});
