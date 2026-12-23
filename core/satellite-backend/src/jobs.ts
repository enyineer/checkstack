import type { JobSpec } from "@checkstack/backend-api";
import { HEARTBEAT_INTERVAL_MS } from "@checkstack/satellite-common";

/**
 * Marks satellites offline when their heartbeat stops. Checked at the same
 * interval as the heartbeat itself.
 *
 * Persisted strings are pinned: they predate the naming convention. Pinned by
 * `scripts/persisted-ids.test.ts`.
 */
export const heartbeatCheckJob = {
  id: "heartbeat-check",
  label: "Check that satellites are online",
  intervalSeconds: Math.round(HEARTBEAT_INTERVAL_MS / 1000),
  names: {
    queue: "satellite-heartbeat",
    group: "satellite-heartbeat-worker",
    jobId: "satellite-heartbeat-check",
  },
} satisfies JobSpec;
