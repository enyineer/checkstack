import {
  createBackendPlugin,
  coreServices,
  createExternalFetch,
  notificationResourceAccessExtensionPoint,
} from "@checkstack/backend-api";
import { AuthApi } from "@checkstack/auth-common";
import { NotificationApi } from "@checkstack/notification-common";
import { notificationFollowExtensionPoint } from "@checkstack/notification-backend";
import {
  UPDATES_MANAGE_RULE_ID,
  UPDATES_PLATFORM_SCOPE,
  createUpdatesSubject,
  pluginMetadata,
  updatesAvailableAlertType,
  updatesCapabilities,
  updatesCollapseKey,
  updatesContract,
  updatesSettings,
  updatesTarget,
} from "@checkstack/updates-common";
import { RELEASES_TIMEOUT_MS, updateCheckUserAgent } from "./check";
import { parseUpdatesEnv } from "./env";
import { dailyCheckJob } from "./jobs";
import { createUpdatesNotificationAccessResolver } from "./notification-access";
import { createUpdatesRouter } from "./router";
import { createUpdatesService } from "./service";
import { updatesStateSettings } from "./state-settings";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerCapabilities(Object.values(updatesCapabilities));

    // Settings definitions: the update check (with its own get/update
    // procedures) and the internal state store. The outbound proxy settings
    // are owned by the outbound-proxy plugin and only read here.
    env.registerSettings(updatesSettings);
    env.registerSettings(updatesStateSettings);

    env.registerInit({
      clients: { notification: NotificationApi, auth: AuthApi },
      deps: {
        settings: coreServices.settings,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        platformInfo: coreServices.platformInfo,
        instanceRuntime: coreServices.instanceRuntime,
      },
      init: async ({
        clients: { notification, auth },
        settings,
        rpc,
        logger,
        platformInfo,
        instanceRuntime,
      }) => {
        const updatesEnv = parseUpdatesEnv({ env: process.env });
        for (const name of updatesEnv.ignored) {
          logger.warn(`Ignoring invalid value of ${name}.`);
        }

        // The platform's releases as a followable resource and the alert type
        // admins hear about (a follow or mute works like any other alert type).
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(updatesTarget);
        follows.registerAlertType(updatesAvailableAlertType);
        env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(
          createUpdatesNotificationAccessResolver({ authClient: auth }),
        );

        const service = createUpdatesService({
          settings,
          env: updatesEnv,
          platformInfo,
          // A secondary (preview) instance never runs the daily check.
          isSecondaryInstance: !instanceRuntime.isDefault,
          createFetch: ({ proxyUrl, noProxy }) =>
            createExternalFetch({
              proxyUrl,
              noProxy,
              userAgent: updateCheckUserAgent({
                version: platformInfo.releaseVersion,
              }),
              timeoutMs: RELEASES_TIMEOUT_MS,
            }),
          listAdminUserIds: () =>
            auth.listUsersWithAccessRule({ accessRule: UPDATES_MANAGE_RULE_ID }),
          sendNotification: async ({
            version,
            runningVersion,
            url,
            adminUserIds,
          }) => {
            await notification.notifyFollowers({
              alertTypeId: updatesAvailableAlertType.alertTypeId,
              about: [
                updatesAvailableAlertType.about(
                  updatesTarget,
                  UPDATES_PLATFORM_SCOPE,
                ),
              ],
              subjects: [
                createUpdatesSubject({
                  id: version,
                  name: `Checkstack ${version}`,
                }),
              ],
              title: `Checkstack ${version} is available`,
              body: `A newer Checkstack release is available.\n\n- Running: v${runningVersion}\n- Latest: ${version}\n\n[Release notes](${url})`,
              importance: "info",
              defaultFollowerUserIds: [...adminUserIds],
              idempotencyKey: `updates:${version}`,
              collapseKey: updatesCollapseKey(UPDATES_PLATFORM_SCOPE),
              action: { label: "Release notes", url },
            });
          },
        });

        rpc.registerRouter(createUpdatesRouter({ service }), updatesContract);

        // One check per cluster per day. A failure is logged and retried by
        // the queue before the next day's run.
        env.registerJob({
          ...dailyCheckJob,
          run: async ({ logger: jobLogger }) => {
            const outcome = await service.runDailyCheck();
            jobLogger.debug(`Updates daily check: ${outcome}`);
          },
        });
      },
    });
  },
});
