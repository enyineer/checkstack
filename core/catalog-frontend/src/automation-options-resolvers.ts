import type {
  AutomationOptionsResolver,
  AutomationOptionsResolverContext,
} from "@checkstack/automation-common";
import { CatalogApi, CATALOG_SYSTEM_OPTIONS_RESOLVER } from "@checkstack/catalog-common";

/** Automation-editor picker over the systems the signed-in user can read. */
export function buildCatalogAutomationResolvers({
  rpcApi,
}: AutomationOptionsResolverContext): Record<string, AutomationOptionsResolver> {
  return {
    [CATALOG_SYSTEM_OPTIONS_RESOLVER]: async () => {
      const { systems } = await rpcApi.forPlugin(CatalogApi).getSystems({});
      return systems
        .map((system) => ({ value: system.id, label: system.name }))
        .toSorted((a, b) => a.label.localeCompare(b.label));
    },
  };
}
