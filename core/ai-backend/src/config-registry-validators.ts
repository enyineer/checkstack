import {
  createOwnedRegistry,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";

/**
 * The validators of the opaque plugin configs a contract carries
 * (`registryConfig` markers), contributed by the platform plugin that owns each
 * registry. The key is the registry id a marker names (`<pluginId>.<registry>`);
 * a plugin may only contribute a validator for a registry in its own namespace
 * (`verify` mode), a duplicate throws naming both plugins, and a plugin's
 * validators leave with it on uninstall.
 */
export function createConfigRegistryValidators() {
  const registry = createOwnedRegistry<ConfigRegistryValidator>({
    name: "ai.configRegistryValidator",
    idMode: "verify",
    idOf: (validator) => validator.registry.id,
  });
  return Object.assign(registry, {
    /** The extension-point handle bound to the contributing plugin. */
    forOwner({ pluginId }: { pluginId: string }) {
      return {
        register: (validator: ConfigRegistryValidator) => {
          registry.register({ owner: { pluginId }, definition: validator });
        },
      };
    },
  });
}
