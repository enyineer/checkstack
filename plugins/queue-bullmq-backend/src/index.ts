import {
  createBackendPlugin,
  coreServices,
  queueBackendExtensionPoint,
} from "@checkstack/backend-api";
import { BullMQPlugin } from "./plugin";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      // The queue manager needs the backends registered: initialize first.
      contributes: [queueBackendExtensionPoint],
      deps: {
        instanceRuntime: coreServices.instanceRuntime,
        logger: coreServices.logger,
      },
      init: async ({ instanceRuntime, logger }) => {
        logger.debug("🔌 Registering BullMQ Queue Plugin...");
        // Fold the instance namespace into every queue's redis key prefix so a
        // secondary instance (e.g. the PR-preview instance) sharing the same
        // redis cannot collide with the default instance's queue state.
        env.getExtensionPoint(queueBackendExtensionPoint).register(
          new BullMQPlugin({ namespace: instanceRuntime.namespace }),
        );
      },
    });
  },
});
