import type {
  AutomationOptionsResolver,
  AutomationOptionsResolverContext,
} from "@checkstack/automation-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { DependencyApi, DEPENDENCY_OPTIONS_RESOLVER } from "@checkstack/dependency-common";

/** Automation-editor picker over dependency edges, labelled "Source → Target". */
export function buildDependencyAutomationResolvers({
  rpcApi,
}: AutomationOptionsResolverContext): Record<string, AutomationOptionsResolver> {
  return {
    [DEPENDENCY_OPTIONS_RESOLVER]: async () => {
      const [{ dependencies }, { systems }] = await Promise.all([
        rpcApi.forPlugin(DependencyApi).getAllDependencies(),
        rpcApi.forPlugin(CatalogApi).getSystems({}),
      ]);
      const nameOf = new Map(systems.map((s) => [s.id, s.name]));
      return dependencies.map((dependency) => {
        const source = nameOf.get(dependency.sourceSystemId) ?? dependency.sourceSystemId;
        const target = nameOf.get(dependency.targetSystemId) ?? dependency.targetSystemId;
        return {
          value: dependency.id,
          label: `${source} → ${target}`,
          description: dependency.label ?? undefined,
        };
      });
    },
  };
}
