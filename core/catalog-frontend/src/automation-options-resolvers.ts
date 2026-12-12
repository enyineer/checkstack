import type { ContributedOption, OptionsResolverArgs } from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";

/**
 * Options of the automation `state` condition's entity picker: the systems the
 * signed-in user can read (systems are the entities whose live health state a
 * `state` condition reads). Config fields holding a system id use
 * `field.resource` instead and need no list here.
 */
export async function resolveStateEntityOptions({
  rpcApi,
}: OptionsResolverArgs): Promise<ContributedOption[]> {
  const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({});
  return systems
    .map((system) => ({ value: system.id, label: system.name, description: system.id }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
}
