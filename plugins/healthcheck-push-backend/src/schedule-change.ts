import type { Logger } from "@checkstack/common";
import type { PushRunRecorder } from "@checkstack/healthcheck-backend-api";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { pushConfigSchema } from "./config";
import { rowSlice, type EndpointStore } from "./endpoint-store";
import { pendingDeadline } from "./schedule";

export type ScheduleChangeStore = Pick<
  EndpointStore,
  "dbNow" | "listForConfiguration" | "moveDeadline"
>;

/**
 * Reaction to an edited check: the pending deadline of its endpoints follows
 * the new schedule. Without it the old schedule stays in force until the next
 * call, so a job moved from hourly to daily is reported missing an hour later.
 *
 * Idempotent (delivery is at least once). A deadline that already passed is
 * left to the sweeper: that call was missed.
 */
export function createScheduleChangeListener({
  store,
  recorder,
  logger,
}: {
  store: ScheduleChangeStore;
  recorder: Pick<PushRunRecorder, "getSliceState">;
  logger: Logger;
}) {
  return async ({ resourceType, ids }: { resourceType: string; ids: string[] }): Promise<void> => {
    if (resourceType !== healthCheckResourceTypes.configuration) return;
    for (const configurationId of ids) {
      for (const endpoint of await store.listForConfiguration({ configurationId })) {
        const now = await store.dbNow();
        if (endpoint.nextDeadline && endpoint.nextDeadline <= now) continue;
        const state = await recorder.getSliceState({ slice: rowSlice({ row: endpoint }) });
        if (state.kind === "unassigned") continue;
        const config = pushConfigSchema.safeParse(state.config);
        if (!config.success) continue;
        const next = pendingDeadline({ config: config.data, endpoint, now });
        if (next?.getTime() === endpoint.nextDeadline?.getTime()) continue;
        await store.moveDeadline({ id: endpoint.id, from: endpoint.nextDeadline, to: next });
        logger.debug(
          `Push endpoint ${endpoint.id}: the next call is now due by ${next?.toISOString() ?? "its first call"}`,
        );
      }
    }
  };
}
