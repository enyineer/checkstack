/**
 * The GitOps kind registry, assembled from each plugin's REAL kind builders with
 * stubbed services: nothing here reconciles anything. Shared by the guards that
 * validate manifests (`gitops-kind-docs.test.ts`, `docs-yaml.test.ts`).
 */
import { createEntityKindRegistry } from "../core/gitops-backend/src";
import { catalogContract, pluginMetadata as catalogMetadata } from "../core/catalog-common/src";
import { pluginMetadata as automationMetadata } from "../core/automation-common/src";
import { buildAutomationKind } from "../core/automation-backend/src/gitops-kinds";
import { environmentKindStatic, groupKindStatic, systemEnvironmentsExtensionStatic, systemGroupsExtensionStatic, systemKindStatic } from "../core/catalog-backend/src/catalog-gitops-kinds";
import { registerHealthcheckGitOpsKinds } from "../core/healthcheck-backend/src/healthcheck-gitops-kinds";
import { registerSloGitOpsKinds } from "../core/slo-backend/src/slo-gitops-kinds";
import { registerSatelliteGitOpsKinds } from "../core/satellite-backend/src/satellite-gitops-kinds";
import { registerDependencyGitOpsKinds } from "../core/dependency-backend/src/dependency-gitops-kinds";
import { registerAnomalyGitOpsKinds } from "../core/anomaly-backend/src/anomaly-gitops-kinds";
import { StrategyRegistry, CollectorRegistryStore } from "../core/healthcheck-execution/src";
import { HttpHealthCheckStrategy } from "../plugins/healthcheck-http-backend/src/strategy";
import { RequestCollector } from "../plugins/healthcheck-http-backend/src/request-collector";
import { pluginMetadata as healthcheckMetadata } from "../core/healthcheck-common/src";
import { pluginMetadata as sloMetadata } from "../core/slo-common/src";
import { pluginMetadata as satelliteMetadata } from "../core/satellite-common/src";
import { pluginMetadata as dependencyMetadata } from "../core/dependency-common/src";
import { pluginMetadata as anomalyMetadata } from "../core/anomaly-common/src";
import { type PluginMetadata } from "../core/common/src";
import { pluginMetadata as httpMetadata } from "../plugins/healthcheck-http-backend/src/plugin-metadata";

export type KindRegistry = ReturnType<typeof createEntityKindRegistry>;

/** The handle the platform gives a plugin: every registration is credited to it. */
function scopedTo({
  registry,
  plugin,
}: {
  registry: KindRegistry;
  plugin: PluginMetadata;
}): KindRegistry {
  return {
    ...registry,
    register: (definition) => registry.register(definition, plugin),
    registerKindExtension: (definition) =>
      registry.registerKindExtension(definition, plugin),
  };
}

const noop = async () => ({ entityId: "stub" });
const noDelete = async () => {};
const unused = () => {
  throw new Error("service is not available in the docs test");
};

export function buildKindRegistry({
  strategies = [{ strategy: new HttpHealthCheckStrategy(), owner: httpMetadata }],
  collectors = [{ collector: new RequestCollector(), owner: httpMetadata }],
}: {
  strategies?: ReadonlyArray<Parameters<StrategyRegistry["register"]>[0]>;
  collectors?: ReadonlyArray<Parameters<CollectorRegistryStore["register"]>[0]>;
} = {}) {
  const kindRegistry = createEntityKindRegistry();
  kindRegistry.register(
    {
      ...systemKindStatic,
      reconcile: noop,
      delete: noDelete,
      deleteProcedure: catalogContract.deleteSystem,
    },
    catalogMetadata,
  );
  kindRegistry.register(
    {
      ...groupKindStatic,
      reconcile: noop,
      delete: noDelete,
      deleteProcedure: catalogContract.deleteGroup,
    },
    catalogMetadata,
  );
  kindRegistry.register(
    {
      ...environmentKindStatic,
      reconcile: noop,
      delete: noDelete,
      deleteProcedure: catalogContract.deleteEnvironment,
    },
    catalogMetadata,
  );
  kindRegistry.registerKindExtension(
    { ...systemGroupsExtensionStatic, reconcile: async () => {} },
    catalogMetadata,
  );
  kindRegistry.registerKindExtension(
    { ...systemEnvironmentsExtensionStatic, reconcile: async () => {} },
    catalogMetadata,
  );
  const healthCheckRegistry = new StrategyRegistry();
  for (const entry of strategies) healthCheckRegistry.register(entry);
  const collectorRegistry = new CollectorRegistryStore();
  for (const entry of collectors) collectorRegistry.register(entry);

  registerHealthcheckGitOpsKinds({
    kindRegistry: scopedTo({ registry: kindRegistry, plugin: healthcheckMetadata }),
    createService: unused,
    getHealthCheckRegistry: () => healthCheckRegistry as never,
    getCollectorRegistry: () => collectorRegistry as never,
    getQueueManager: unused,
    getDb: unused,
    getCatalogClient: unused,
    getStatusCache: unused,
  } as never);
  // The real Automation kind, minus its semantic check (it needs the live
  // write path, which validates action configs against installed actions).
  const { validate: _automationValidate, ...automationKind } = buildAutomationKind({
    getWrites: unused,
  });
  kindRegistry.register(automationKind, automationMetadata);
  registerSloGitOpsKinds({
    kindRegistry: scopedTo({ registry: kindRegistry, plugin: sloMetadata }),
    getWrites: unused,
    healthCheckExists: unused,
  });
  registerSatelliteGitOpsKinds({
    kindRegistry: scopedTo({ registry: kindRegistry, plugin: satelliteMetadata }),
    getLifecycle: unused,
  });
  registerDependencyGitOpsKinds({
    kindRegistry: scopedTo({ registry: kindRegistry, plugin: dependencyMetadata }),
    getService: unused,
    getLifecycle: unused,
  });
  registerAnomalyGitOpsKinds({
    kindRegistry: scopedTo({ registry: kindRegistry, plugin: anomalyMetadata }),
    getConfigWriter: unused,
  });
  return kindRegistry;
}
