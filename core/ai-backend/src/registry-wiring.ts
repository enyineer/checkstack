import type { ExtensionPointFactory } from "@checkstack/backend-api";
import { assertQualifiedBy } from "@checkstack/common";
import type {
  AiGuidanceExtensionPoint,
  AiToolExtensionPoint,
} from "@checkstack/ai-backend-api";
import type { AiToolRegistry } from "./tool-registry";
import type { GuidanceRegistry } from "./guidance";

/**
 * Build the hand-authored tool extension point that feeds a tool {@link
 * AiToolRegistry}. Factored out of the plugin `register()` so the exact
 * production wiring (name qualification) is unit-testable without standing up a
 * full plugin environment.
 *
 * `register` qualifies a hand-authored tool's name with the registering plugin
 * id. A name that is already dotted must be in the registering plugin's own
 * namespace: a plugin cannot publish a tool as `healthcheck.x` (the model and
 * the audit log attribute a tool to its namespace). Contract-projected tools do
 * NOT come through here: they are registered by `createContractToolSync` from
 * the live contract map.
 */
export function createRegistryExtensionPoints({
  registry,
}: {
  registry: AiToolRegistry;
}): {
  toolExtensionPoint: ExtensionPointFactory<AiToolExtensionPoint>;
} {
  const toolExtensionPoint: ExtensionPointFactory<AiToolExtensionPoint> = ({
    plugin,
  }) => ({
    register: ({ tool, aliases }) => {
      if (tool.name.includes(".")) {
        assertQualifiedBy({
          id: tool.name,
          pluginId: plugin.pluginId,
          kind: "AI tool",
        });
      }
      const qualifiedName = tool.name.includes(".")
        ? tool.name
        : `${plugin.pluginId}.${tool.name}`;
      registry.register(
        { ...tool, name: qualifiedName },
        {
          aliases: aliases ? [...aliases] : undefined,
          owner: { pluginId: plugin.pluginId },
        },
      );
    },
  });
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
}): ExtensionPointFactory<AiGuidanceExtensionPoint> {
  return ({ plugin }) => ({
    register: (section) => {
      if (section.id.includes(".")) {
        assertQualifiedBy({
          id: section.id,
          pluginId: plugin.pluginId,
          kind: "AI guidance section",
        });
      }
      guidance.register(
        {
          ...section,
          id: section.id.includes(".")
            ? section.id
            : `${plugin.pluginId}.${section.id}`,
        },
        { pluginId: plugin.pluginId },
      );
    },
  });
}
