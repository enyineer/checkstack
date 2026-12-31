import { notificationFollowExtensionPoint, notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { AuthApi } from "@checkstack/auth-common";
import { extractErrorMessage } from "@checkstack/common";
import { upgradeNoticeExtensionPoint } from "@checkstack/updates-backend-api";
import { outboundNetworkRef } from "@checkstack/outbound-proxy-backend-api";
import { NotificationApi } from "@checkstack/notification-common";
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
import {
  createUpgradeNoticeRegistry,
  createUpgradeNotices,
  upgradeHistorySettings,
} from "./upgrade-notices";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerCapabilities(Object.values(updatesCapabilities));

    // Settings definitions: the update check (with its own get/update
    // procedures) and the internal state store. The outbound network
    // settings are owned by the outbound-proxy plugin; the check reaches the
    // internet through its service.
    env.registerSettings({ definition: updatesSettings });
    env.registerSettings({ definition: updatesStateSettings });
    env.registerSettings({ definition: upgradeHistorySettings });

    // "What changed in this upgrade": plugins contribute, administrators read.
    const upgradeNotices = createUpgradeNoticeRegistry();
    env.registerExtensionPoint({
      ref: upgradeNoticeExtensionPoint,
      create: ({ plugin }) => upgradeNotices.forOwner({ plugin }),
    });

    env.registerInit({
      clients: { notification: NotificationApi, auth: AuthApi },
      deps: {
        settings: coreServices.settings,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        platformInfo: coreServices.platformInfo,
        instanceRuntime: coreServices.instanceRuntime,
        network: outboundNetworkRef,
      },
      init: async ({
        clients: { notification, auth },
        settings,
        rpc,
        logger,
        platformInfo,
        instanceRuntime,
        network,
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
          createFetch: () =>
            network.externalFetch({
              userAgent: updateCheckUserAgent({
                version: platformInfo.releaseVersion,
              }),
              timeoutMs: RELEASES_TIMEOUT_MS,
              useMirrors: true,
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
              // notification-stage-none: a new release is news, nothing that ends
              alertTypeId: updatesAvailableAlertType.id,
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

        const upgrades = createUpgradeNotices({
          settings,
          releaseVersion: platformInfo.releaseVersion,
          hasAdministrators: async () => {
            const administrators = await auth.listUsersWithAccessRule({
              accessRule: UPDATES_MANAGE_RULE_ID,
              limit: 1,
            });
            return administrators.length > 0;
          },
          ranBefore1: () => auth.hasPeopleFromBeforeAccessModel(),
          logger,
        });

        rpc.registerRouter({
          router: createUpdatesRouter({
            service,
            getUpgradeSummary: () => upgrades.getSummary({ notices: upgradeNotices.list() }),
          }),
          contract: updatesContract,
        });

        // One check per cluster per day. A failure is logged and retried by
        // the queue before the next day's run.
        env.registerJob({
          ...dailyCheckJob,
          run: async ({ logger: jobLogger }) => {
            const outcome = await service.runDailyCheck();
            jobLogger.debug(`Updates daily check: ${outcome}`);
          },
        });
        return { upgrades };
      },
      // Once every plugin is ready: telling a new installation from an existing
      // one asks the auth plugin whether anybody is there yet.
      afterPluginsReady: async ({ initResult, logger }) => {
        try {
          await initResult.upgrades.recordStart();
        } catch (error) {
          logger.warn(`Could not record the running release: ${extractErrorMessage(error)}`);
        }
      },
    });
  },
});
