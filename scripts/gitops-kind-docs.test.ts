import { describe, expect, it } from "bun:test";
import { createEntityKindRegistry, validateKindDocs } from "../core/gitops-backend/src";
import { validateManifest } from "../core/gitops-backend/src/manifest/validate-manifest";
import { pluginMetadata as catalogMetadata } from "../core/catalog-common/src";
import { pluginMetadata as automationMetadata } from "../core/automation-common/src";
import { AutomationDefinitionSchema } from "../core/automation-common/src";
import { CHECKSTACK_API_VERSION } from "../core/gitops-common/src";
import {
  environmentKindStatic,
  groupKindStatic,
  systemEnvironmentsExtensionStatic,
  systemGroupsExtensionStatic,
  systemKindStatic,
} from "../core/catalog-backend/src/catalog-gitops-kinds";
import { automationKindDocs } from "../core/automation-backend/src/gitops-kind-docs";
import { registerHealthcheckGitOpsKinds } from "../core/healthcheck-backend/src/healthcheck-gitops-kinds";
import { registerSloGitOpsKinds } from "../core/slo-backend/src/slo-gitops-kinds";
import { registerSatelliteGitOpsKinds } from "../core/satellite-backend/src/satellite-gitops-kinds";
import { registerDependencyGitOpsKinds } from "../core/dependency-backend/src/dependency-gitops-kinds";
import { registerAnomalyGitOpsKinds } from "../core/anomaly-backend/src/anomaly-gitops-kinds";
import { CoreHealthCheckRegistry } from "../core/backend/src/services/health-check-registry";
import { CoreCollectorRegistry } from "../core/backend/src/services/collector-registry";
import { HttpHealthCheckStrategy } from "../plugins/healthcheck-http-backend/src/strategy";
import { RequestCollector } from "../plugins/healthcheck-http-backend/src/request-collector";
import { pluginMetadata as healthcheckMetadata } from "../core/healthcheck-common/src";
import { pluginMetadata as sloMetadata } from "../core/slo-common/src";
import { pluginMetadata as satelliteMetadata } from "../core/satellite-common/src";
import { pluginMetadata as dependencyMetadata } from "../core/dependency-common/src";
import { pluginMetadata as anomalyMetadata } from "../core/anomaly-common/src";
import type { PluginMetadata } from "../core/common/src";
import { pluginMetadata as httpMetadata } from "../plugins/healthcheck-http-backend/src/plugin-metadata";

/**
 * Every kind and extension in the platform documents itself, and every example
 * it documents is a valid manifest under the real schemas and validators. The
 * registry is assembled from each plugin's real kind builders with stubbed
 * services (nothing here reconciles anything).
 */
type KindRegistry = ReturnType<typeof createEntityKindRegistry>;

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
    registerKind: (definition) => registry.registerKind(definition, plugin),
    registerKindExtension: (definition) =>
      registry.registerKindExtension(definition, plugin),
  };
}

function buildRegistry() {
  const kindRegistry = createEntityKindRegistry();
  const noop = async () => ({ entityId: "stub" });
  const noDelete = async () => {};

  kindRegistry.registerKind(
    { ...systemKindStatic, reconcile: noop, delete: noDelete },
    catalogMetadata,
  );
  kindRegistry.registerKind(
    { ...groupKindStatic, reconcile: noop, delete: noDelete },
    catalogMetadata,
  );
  kindRegistry.registerKind(
    { ...environmentKindStatic, reconcile: noop, delete: noDelete },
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
  kindRegistry.registerKind(
    {
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Automation",
      specSchema: AutomationDefinitionSchema,
      docs: automationKindDocs,
      reconcile: noop,
      delete: noDelete,
    },
    automationMetadata,
  );

  const healthCheckRegistry = new CoreHealthCheckRegistry();
  healthCheckRegistry.registerWithOwner(new HttpHealthCheckStrategy(), httpMetadata);
  const collectorRegistry = new CoreCollectorRegistry();
  collectorRegistry.registerWithOwner(new RequestCollector(), httpMetadata);

  const unused = () => {
    throw new Error("service is not available in the docs test");
  };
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
  registerSloGitOpsKinds({
    kindRegistry: scopedTo({ registry: kindRegistry, plugin: sloMetadata }),
    getService: unused,
  });
  registerSatelliteGitOpsKinds({
    kindRegistry: scopedTo({ registry: kindRegistry, plugin: satelliteMetadata }),
    getService: unused,
  });
  registerDependencyGitOpsKinds({
    kindRegistry: scopedTo({ registry: kindRegistry, plugin: dependencyMetadata }),
    getService: unused,
  });
  registerAnomalyGitOpsKinds({
    kindRegistry: scopedTo({ registry: kindRegistry, plugin: anomalyMetadata }),
    getService: unused,
  });
  return kindRegistry;
}

describe("GitOps kind documentation", () => {
  const kindRegistry = buildRegistry();

  it("documents every kind and every extension", () => {
    const descriptions = kindRegistry.describeKinds();
    expect(descriptions.map((d) => d.kind).toSorted()).toEqual([
      "Automation",
      "Environment",
      "Group",
      "Healthcheck",
      "SLO",
      "Satellite",
      "System",
    ]);
    for (const description of descriptions) {
      expect(description.documented).toBe(true);
      expect(description.plugin?.title).toBeTruthy();
      for (const extension of description.extensions) {
        expect(extension.docs).toBeDefined();
      }
    }
    const system = descriptions.find((d) => d.kind === "System");
    expect(system?.extensions.map((e) => e.namespace).toSorted()).toEqual([
      "anomaly",
      "dependencies",
      "environments",
      "groups",
      "healthchecks",
    ]);
  });

  it("validates every documented example against the real schemas", async () => {
    const problems = await validateKindDocs({
      kindRegistry,
      requireDocs: true,
    });
    expect(problems).toEqual([]);
  });

  it("reports an unknown strategy together with the missing fields", async () => {
    const result = await validateManifest({
      content: `apiVersion: ${CHECKSTACK_API_VERSION}
kind: Healthcheck
metadata:
  name: broken
spec:
  strategy: nope
`,
      kindRegistry,
      lookupProvenance: async () => [],
      secretExists: async () => true,
    });
    const paths = result.documents[0]?.issues.map((issue) => issue.path) ?? [];
    expect(paths).toContain("spec.intervalSeconds");
    expect(paths).toContain("spec.config");
    expect(paths).toContain("spec.strategy");
  });
});
