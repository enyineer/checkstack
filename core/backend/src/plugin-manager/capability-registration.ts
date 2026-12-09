import type { CapabilityDefinition } from "@checkstack/common";

/**
 * A plugin may only register capabilities it owns: the capability's `pluginId`
 * (taken from the `pluginMetadata` passed to `defineCapabilities`) must equal
 * the registering plugin's id. Without this a plugin could register a
 * capability under another plugin's namespace.
 */
export function assertCapabilitiesOwnedBy({
  pluginId,
  capabilities,
}: {
  pluginId: string;
  capabilities: readonly CapabilityDefinition[];
}): void {
  const foreign = capabilities.filter(
    (capability) => capability.pluginId !== pluginId,
  );
  if (foreign.length > 0) {
    throw new Error(
      `Plugin "${pluginId}" tried to register capabilities owned by another plugin: ${foreign
        .map((capability) => capability.id)
        .join(", ")}. Define them with this plugin's own pluginMetadata.`,
    );
  }
}
