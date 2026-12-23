import { legacyApi } from "./legacy-api";
import { notificationFollowExtensionPoint, notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { AuthApi } from "@checkstack/auth-common";
import type { InferClient } from "@checkstack/common";
import {
  queueCapabilities,
  pluginMetadata,
  queueContract,
  queueAndCacheSettingsPage,
  queueLagAlertType,
  queueLagProblem,
  queueLagThresholds,
  queueTarget,
  QUEUE_LAG_CHANGED,
} from "@checkstack/queue-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { NotificationApi } from "@checkstack/notification-common";
import { deferProblemKind, problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import { createQueueRouter } from "./router";
import { buildQueueLagProblemDispatch, createQueueLagChecker } from "./problems";
import { createQueueNotificationAccessResolver } from "./notification-access";

/** How often the queue lag is checked (one pod per tick). */
export const queueLagCheckJob = { id: "lag-check", label: "Check for waiting jobs", intervalSeconds: 60 } as const;

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerCapabilities(Object.values(queueCapabilities));

    // ─── Problems: "Queue lag" ─────────────────────────────────────────────
    // A once-a-minute job compares the queue's pending count with the lag
    // thresholds and reports it; the problems platform owns the lifecycle and
    // calls `notify` from its outbox (queue settings readers hear about it
    // without a follow).
    let problemNotifications: InferClient<typeof NotificationApi> | undefined;
    const lagProblems = deferProblemKind({ kind: queueLagProblem,
      notify: async (context) => {
        if (!problemNotifications) {
          throw new Error("Notification client not ready yet; the outbox retries");
        }
        await problemNotifications.notifyFollowers(buildQueueLagProblemDispatch({ context }));
      },
    });

    env.registerInit({
      clients: { notification: NotificationApi, auth: AuthApi },
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        settings: coreServices.settings,
        queueManager: coreServices.queueManager,
        signalService: coreServices.signalService,
      },
      init: async ({
        clients: { notification, auth: authClient },
        logger,
        rpc,
        settings,
        queueManager,
        signalService,
      }) => {
        // Problem kinds are contributed from init (register() only declares).
        lagProblems.registerOn({ extensionPoint: env.getExtensionPoint(problemKindExtensionPoint), logger });
        logger.debug("📋 Initializing Queue Settings Backend...");

        // 4. Register oRPC router
        const queueRouter = createQueueRouter({ settings });
        rpc.registerRouter({ router: queueRouter, contract: queueContract, legacyApi });
        // Settings > Platform > Queue and cache (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [queueAndCacheSettingsPage] },
        });

        problemNotifications = notification;
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(queueTarget);
        follows.registerAlertType(queueLagAlertType);
        // The queue carries no per-object grants: a person hears about it with
        // the queue settings read rule, a team channel while a current manager
        // of the team holds it.
        env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(
          createQueueNotificationAccessResolver({ authClient }),
        );

        // The pending count comes from the active queue driver: cluster-wide
        // for BullMQ, this pod's own queue for the in-memory driver (which is
        // single-instance only anyway).
        const checkQueueLag = createQueueLagChecker({
          handle: lagProblems,
          getPending: async () => {
            const stats = await queueManager.getAggregatedStats();
            return stats.pending;
          },
          getThresholds: () => settings.get(queueLagThresholds),
          broadcast: (payload) =>
            signalService.broadcast({ signal: QUEUE_LAG_CHANGED, payload }),
        });
        env.registerJob({
          ...queueLagCheckJob,
          run: async () => {
            await checkQueueLag();
          },
        });
      },
    });
  },
});
