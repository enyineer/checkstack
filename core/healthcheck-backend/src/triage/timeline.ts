import { catalogResourceTypes } from "@checkstack/catalog-common";
import type { StatusKind } from "@checkstack/common";
import {
  healthCheckAccess,
  type HeartbeatBucket,
  type HeartbeatStatus,
} from "@checkstack/healthcheck-common";
import type {
  TriageTimelineBucket,
  TriageTimelineProvider,
} from "@checkstack/triage-backend-api";
import type { HeartbeatReader } from "../heartbeat";

const STATUS_OF: Readonly<Record<HeartbeatStatus, StatusKind | null>> = {
  healthy: "up",
  degraded: "degraded",
  unhealthy: "down",
  no_data: null,
};

/** PURE: a heartbeat strip as the wall's status strip. */
export function heartbeatToTimeline({
  buckets,
}: {
  buckets: readonly HeartbeatBucket[];
}): TriageTimelineBucket[] {
  return buckets.map((bucket) => ({ status: STATUS_OF[bucket.status] }));
}

/**
 * The health-check strip of the wall screen: the bulk heartbeat (one
 * set-based, shared-cache read). Triage gates it per principal on
 * `healthcheck.status`, the same rule and resource type as the
 * `getBulkSystemHeartbeat` RPC.
 */
export function createHeartbeatTimelineProvider({
  reader,
}: {
  reader: Pick<HeartbeatReader, "read">;
}): TriageTimelineProvider {
  return {
    id: "healthcheck.timeline",
    label: "Health checks",
    accessRule: healthCheckAccess.status,
    resourceType: catalogResourceTypes.system,
    readTimelines: async ({ systemIds, window, environmentId }) => {
      const strips = await reader.read({
        systemIds,
        startDate: window.from,
        endDate: window.to,
        buckets: window.buckets,
        environmentId,
      });
      return Object.fromEntries(
        Object.entries(strips).map(([systemId, buckets]) => [
          systemId,
          { buckets: heartbeatToTimeline({ buckets }) },
        ]),
      );
    },
  };
}
