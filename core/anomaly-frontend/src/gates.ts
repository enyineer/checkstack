import type { Gate } from "@checkstack/common";
import { anomalyAccess } from "@checkstack/anomaly-common";

/**
 * Gate of the anomalies page, shared by the route and every link INTO it (the
 * system hub's "All anomalies"). The feed is not team-scoped; the rules tab is
 * additionally gated per health check by its own procedure.
 */
export const anomaliesIndexGate: Gate = { anyRule: [anomalyAccess.feed.read] };
