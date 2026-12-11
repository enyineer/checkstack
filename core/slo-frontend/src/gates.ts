import type { Gate } from "@checkstack/common";
import { sloAccess } from "@checkstack/slo-common";

/**
 * Gate of the SLO index, shared by the route and every link INTO it (the
 * system hub's "All SLOs"). One index for viewing and managing SLOs.
 * Read-gated; create, edit and delete are gated per action on the contract
 * (team-scoped users with a system or SLO grant see them).
 */
export const slosIndexGate: Gate = { anyRule: [sloAccess.slo.read] };
