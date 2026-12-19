import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { LdapHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { BindCollector } from "./bind-collector";
import { SearchCollector } from "./search-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        const strategies = env.getExtensionPoint(healthCheckStrategyExtensionPoint);
        const collectors = env.getExtensionPoint(healthCheckCollectorExtensionPoint);
        logger.debug("Registering LDAP Health Check Strategy...");
        strategies.register(new LdapHealthCheckStrategy());
        collectors.register(new BindCollector());
        collectors.register(new SearchCollector());
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
