import type { Gate } from "@checkstack/common";
import { healthCheckContract } from "@checkstack/healthcheck-common";

/**
 * Who may CREATE a health check: the same two writes the editor's Save uses.
 * `createConfiguration` (the global rule or a team creator grant) OR
 * `createAndAssign` (parent-gated on MANAGE of a system, so a system's owning
 * team creates checks for its own systems). Gating "Create check" on
 * `createConfiguration` alone hid the button from team members whose save
 * the backend accepts (final UX critique H8).
 */
export const createHealthCheckGate: Gate = {
  any: [
    { procedure: healthCheckContract.createConfiguration },
    { procedure: healthCheckContract.createAndAssign },
  ],
};
