import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import {
  coreServices,
  createBackendPlugin,
  type SafeDatabase,
} from "@checkstack/backend-api";
import type { InferClient } from "@checkstack/common";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint } from "@checkstack/automation-backend-api";
import { NotificationApi } from "@checkstack/notification-common";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import {
  webhookDeliveryAlertType,
  webhookDeliveryProblem,
} from "@checkstack/integration-webhook-common";
import { pluginMetadata } from "./plugin-metadata";
import {
  createWebhookSendAction,
  webhookDeliveryArtifactType,
} from "./automations";
import {
  createDeliveryHealthTracker,
  createPostgresEndpointHealthStore,
} from "./delivery-health";
import { buildWebhookProblemDispatch } from "./problems";
import * as schema from "./schema";

// State & scale: the per-endpoint failure streak lives in Postgres
// (`webhook_endpoint_health`, atomic `+ 1` upsert), so deliveries on any pod
// count toward one streak; the problem lifecycle is the problems platform's.
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      schema,
      clients: { notification: NotificationApi },
      deps: { logger: coreServices.logger },
      init: async ({ database, logger, clients }) => {
        // ─── Problems: "Webhook deliveries failing" ────────────────────────
        // (Extension points are contributed from init, never register().)
        const notifications: InferClient<typeof NotificationApi> = clients.notification;
        const deliveryProblems = env
          .getExtensionPoint(problemKindExtensionPoint)
          .register({ kind: webhookDeliveryProblem,
            notify: async (context) => {
              await notifications.notifyFollowers(buildWebhookProblemDispatch({ context }));
            },
          });

        env
          .getExtensionPoint(notificationFollowExtensionPoint)
          .registerAlertType(webhookDeliveryAlertType);

        const deliveryHealth = createDeliveryHealthTracker({
          store: createPostgresEndpointHealthStore({
            db: database as SafeDatabase<typeof schema>,
          }),
          problems: deliveryProblems,
          logger,
        });

        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .register(webhookDeliveryArtifactType);
        env
          .getExtensionPoint(automationActionExtensionPoint)
          .register(createWebhookSendAction({ deliveryHealth }));
      },
    });
  },
});
