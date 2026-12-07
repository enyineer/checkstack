import type { PluginMetadata } from "@checkstack/common";
import type {
  AiGuidanceExtensionPoint,
  AiToolExtensionPoint,
} from "./extension-points";
import type { AiToolRegistry } from "./tool-registry";
import type { GuidanceRegistry } from "./guidance";

/**
 * Build the hand-authored tool extension point that feeds a tool {@link
 * AiToolRegistry}. Factored out of the plugin `register()` so the exact
 * production wiring (name qualification) is unit-testable without standing up a
 * full plugin environment.
 *
 * `registerTool` qualifies a hand-authored tool's name with the registering
 * plugin id (unless already qualified). Contract-projected tools do NOT come
 * through here: they are registered by `createContractToolSync` from the live
 * contract map.
 */
export function createRegistryExtensionPoints({
  registry,
}: {
  registry: AiToolRegistry;
}): {
  toolExtensionPoint: AiToolExtensionPoint;
} {
  const toolExtensionPoint: AiToolExtensionPoint = {
    registerTool: (tool, metadata: PluginMetadata) => {
      const qualifiedName = tool.name.includes(".")
        ? tool.name
        : `${metadata.pluginId}.${tool.name}`;
      registry.register({ ...tool, name: qualifiedName });
    },
  };
  return { toolExtensionPoint };
}

/**
 * Build the {@link AiGuidanceExtensionPoint} implementation that feeds a
 * {@link GuidanceRegistry}. A contributed section id is qualified with the
 * contributing plugin id so two plugins can never collide.
 */
export function createGuidanceExtensionPoint({
  guidance,
}: {
  guidance: GuidanceRegistry;
}): AiGuidanceExtensionPoint {
  return {
    contribute: (section, metadata: PluginMetadata) => {
      guidance.contribute({
        ...section,
        id: section.id.includes(".")
          ? section.id
          : `${metadata.pluginId}.${section.id}`,
      });
    },
  };
}
