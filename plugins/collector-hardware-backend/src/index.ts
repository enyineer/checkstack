import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { CpuCollector, MemoryCollector, DiskCollector } from "./collectors";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
      },
      init: async ({ logger }) => {
        const collectors = env.getExtensionPoint(healthCheckCollectorExtensionPoint);
        logger.debug("🔌 Registering hardware collectors...");

        // Register all hardware collectors
        // Owner plugin metadata is auto-injected via scoped factory
        collectors.register(new CpuCollector());
        collectors.register(new MemoryCollector());
        collectors.register(new DiskCollector());

        logger.info("✅ Hardware collectors registered (CPU, Memory, Disk)");
      },
    });
  },
});
