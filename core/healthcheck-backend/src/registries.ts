import type { BackendPluginRegistry } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
  healthCheckTemplateExtensionPoint,
  healthcheckServices,
} from "@checkstack/healthcheck-backend-api";
import {
  createHealthCheckRegistries,
  type StrategyRegistry,
  type CollectorRegistryStore,
  type StrategyTemplateStore,
} from "@checkstack/healthcheck-execution";

/**
 * The health-check plugin OWNS the strategy and collector registries: it
 * offers both extension points (strategy and collector plugins contribute
 * through them) and provides the read-side registry services every other
 * plugin depends on. Both registries are owned registries, so the host's
 * generic uninstall sweep removes a plugin's contributions with no
 * health-check special case.
 */
export function registerHealthCheckRegistries({
  env,
}: {
  env: Pick<
    BackendPluginRegistry,
    "registerExtensionPoint" | "registerService"
  >;
}): {
  strategies: StrategyRegistry;
  collectors: CollectorRegistryStore;
  templates: StrategyTemplateStore;
} {
  const {
    strategies,
    collectors,
    templates,
    strategyPoint,
    collectorPoint,
    templatePoint,
  } = createHealthCheckRegistries();
  env.registerExtensionPoint({
    ref: healthCheckStrategyExtensionPoint,
    create: strategyPoint,
  });
  env.registerExtensionPoint({
    ref: healthCheckCollectorExtensionPoint,
    create: collectorPoint,
  });
  env.registerExtensionPoint({
    ref: healthCheckTemplateExtensionPoint,
    create: templatePoint,
  });
  env.registerService({
    ref: healthcheckServices.healthCheckRegistry,
    impl: strategies,
  });
  env.registerService({
    ref: healthcheckServices.collectorRegistry,
    impl: collectors,
  });
  return { strategies, collectors, templates };
}
