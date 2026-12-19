import type { Gate } from "@checkstack/common";
import { incidentContract } from "@checkstack/incident-common";

/**
 * Gate of the incidents index (`/incidents`), shared by the route and every
 * link INTO it (the system hub's "All incidents"), so a link is clickable for
 * exactly the callers the page admits. Read-gated (anonymous holds
 * `incident.read` by default); a team-scoped manager without the read rule
 * reaches it too: a grant on an incident (`getIncident`) or on a system
 * (`getBulkIncidentsForSystems`).
 */
export const incidentsIndexGate: Gate = {
  any: [
    { procedure: incidentContract.getIncident },
    { procedure: incidentContract.getBulkIncidentsForSystems },
  ],
};
