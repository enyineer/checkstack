import {
  AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER,
  type AutomationOptionsResolver,
  type AutomationOptionsResolverContext,
} from "@checkstack/automation-common";
import { CatalogApi, CATALOG_SYSTEM_OPTIONS_RESOLVER } from "@checkstack/catalog-common";

/**
 * Automation-editor pickers over the systems the signed-in user can read:
 * catalog's own `catalog.systems` name, plus the platform-owned `state`
 * condition entity picker (systems are the entities whose live health state a
 * `state` condition reads).
 */
export function buildCatalogAutomationResolvers({
  rpcApi,
}: AutomationOptionsResolverContext): Record<string, AutomationOptionsResolver> {
  return {
    [CATALOG_SYSTEM_OPTIONS_RESOLVER]: async () => {
      const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({});
      return systems
        .map((system) => ({ value: system.id, label: system.name }))
        .toSorted((a, b) => a.label.localeCompare(b.label));
    },
    [AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER]: async () => {
      const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({});
      return systems.map((system) => ({
        value: system.id,
        label: system.name,
        description: system.id,
      }));
    },
  };
}
