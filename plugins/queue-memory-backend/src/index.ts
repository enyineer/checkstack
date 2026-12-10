import {
  createBackendPlugin,
  coreServices,
  queueBackendExtensionPoint,
} from "@checkstack/backend-api";
import { InMemoryQueuePlugin } from "./plugin";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      // The queue manager needs the backends registered: initialize first.
      contributes: [queueBackendExtensionPoint],
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        logger.debug("🔌 Registering In-Memory Queue Plugin...");
        env.getExtensionPoint(queueBackendExtensionPoint).register(
          new InMemoryQueuePlugin(),
        );
      },
    });
  },
});
