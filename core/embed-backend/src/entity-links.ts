import {
  createOwnedRegistry,
  type OwnedRegistry,
} from "@checkstack/backend-api";
import type { EntityLinkProvider } from "@checkstack/embed-backend-api";

/**
 * The entity-link providers behind `entityLinkProviderExtensionPoint`. The
 * provider id is qualified with the contributing plugin ("prefix"); a second
 * provider with the same id from the same plugin throws, and a plugin's
 * providers leave on uninstall.
 */
export function createEntityLinkProviderRegistry(): OwnedRegistry<EntityLinkProvider> {
  return createOwnedRegistry<EntityLinkProvider>({
    name: "embed.entityLink",
    idMode: "prefix",
  });
}
