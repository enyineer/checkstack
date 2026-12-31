import type { Gate } from "@checkstack/common";
import {
  healthCheckAccess,
  healthCheckContract,
} from "@checkstack/healthcheck-common";

/**
 * Gate of the health check index, shared by the route and every link INTO it
 * (the system hub's "All health checks"). The index is a READ surface (D16):
 * a `configuration.read` holder opens the list (create/edit/pause/delete are
 * gated per action inside the page). Team-scoped managers reach it too: a
 * grant on a health check (`updateConfiguration`) or on a SYSTEM
 * (`getSystemConfigurations`, the system-read-gated call behind the catalog's
 * per-system "Manage health checks" link, whose filtered view loads through
 * it).
 */
export const healthChecksIndexGate: Gate = {
  any: [
    { anyRule: [healthCheckAccess.configuration.read] },
    { procedure: healthCheckContract.getSystemConfigurations },
    { procedure: healthCheckContract.updateConfiguration },
  ],
};
