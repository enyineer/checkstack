import { coreHooks, createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { entityExtensionPoint } from "@checkstack/automation-backend-api";
import { CATALOG_SYSTEM_ENTITY_KIND } from "@checkstack/catalog-backend-api";
import {
  healthCheckCollectorExtensionPoint,
  healthCheckStrategyExtensionPoint,
  healthcheckServices,
} from "@checkstack/healthcheck-backend-api";
import {
  PUSH_API_SEGMENT,
  pushContract,
} from "@checkstack/healthcheck-push-common";
import { PingCollector } from "./ping-collector";
import { pushObservationSchema } from "./observation";
import { createEndpointStore } from "./endpoint-store";
import { createEndpointService } from "./endpoint-service";
import { MAX_PING_BODY_BYTES } from "./ping-request";
import { createPingHandler } from "./ping-handler";
import { createPushRouter } from "./router";
import { sweepJob } from "./jobs";
import { createScheduleChangeListener } from "./schedule-change";
import { sweepMissedPings } from "./sweeper";
import { PushHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import * as schema from "./schema";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rateLimiter: coreServices.rateLimiter,
        recorder: healthcheckServices.pushRunRecorder,
      },
      init: async ({ logger, database, rpc, rateLimiter, recorder }) => {
        const store = createEndpointStore({ db: database });
        const initResult = { store, recorder, logger };

        // The strategy reads "the last ping" for "Test now" from the store.
        const strategy = new PushHealthCheckStrategy({
          loadLast: async (args) => {
            const row = await store.find({ slice: args });
            if (!row?.lastPing || !row.lastPingAt) return;
            const observation = pushObservationSchema.safeParse(row.lastPing);
            if (!observation.success) return;
            return { observation: observation.data, receivedAt: row.lastPingAt };
          },
        });
        env.getExtensionPoint(healthCheckStrategyExtensionPoint).register(strategy);
        env.getExtensionPoint(healthCheckCollectorExtensionPoint).register(new PingCollector());

        // The management API (create / rotate / revoke the URL).
        const service = createEndpointService({ store, recorder, logger });
        rpc.registerRouter({
          router: createPushRouter({ service }),
          contract: pushContract,
        });

        // The public ping endpoint at the short, stable `/api/push/<token>`
        // (not `/api/healthcheck-push/...`): the URL is pasted into crontabs
        // and CI, so it must never change with the plugin id. The token is the
        // first path segment after the mount and is redacted in request logs.
        rpc.registerHttpHandler({
          handler: createPingHandler({ store, recorder, rateLimiter, logger }),
          mount: { segment: PUSH_API_SEGMENT, secretPathSegments: 1 },
          maxBodyBytes: MAX_PING_BODY_BYTES,
        });

        // Missed-call detection: one repeatable job, claimed atomically.
        env.registerJob({
          ...sweepJob,
          run: async () => {
            const swept = await sweepMissedPings({ store, recorder, logger });
            if (swept.recorded > 0 || swept.skipped > 0) {
              logger.debug(
                `Push sweep: ${swept.recorded} missed run(s) recorded, ${swept.skipped} skipped`,
              );
            }
          },
        });
        return initResult;
      },
      afterPluginsReady: async ({ initResult, onHook }) => {
        // A deleted system leaves no endpoint behind. Delivered once per
        // cluster (work-queue); the sweeper also drops any endpoint whose
        // assignment is gone, so a missed tombstone is cleaned up later.
        env.getExtensionPoint(entityExtensionPoint).onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstone only
            await initResult.store.removeBySystem({ systemId: change.id });
            initResult.logger.debug(`Removed the push endpoints of deleted system ${change.id}`);
          },
          delivery: { mode: "work-queue", workerGroup: "system-cleanup", staleAfterSeconds: "never" },
        });
        onHook({
          hook: coreHooks.resourceUpdated,
          listener: createScheduleChangeListener(initResult),
          options: {
            mode: "work-queue",
            workerGroup: "schedule-change",
            staleAfterSeconds: "never",
          },
        });
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
