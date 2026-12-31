import {
  createOwnedRegistry,
  type OwnedRegistry,
} from "@checkstack/backend-api";
import { resolveText } from "@checkstack/common";
import {
  PortDeclarationSchema,
  pluginMetadata,
} from "@checkstack/voice-common";
import {
  flowNodeTypeInfoOf,
  type FlowNodeTypeDefinition,
  type FlowNodeTypeExtensionPoint,
} from "@checkstack/voice-backend-api";
import { builtInFlowNodeTypes } from "./built-in";

/** The registered flow node types. Registration is buffered by the extension point, so load order does not matter. */
export type FlowNodeTypeRegistry = OwnedRegistry<FlowNodeTypeDefinition>;

const LOCAL_ID_PATTERN = /^[a-z][\da-z-]{0,39}$/;
const MAX_PORT_DECLARATIONS = 20;

/**
 * The owned registry behind `flowNodeTypeExtensionPoint`. Ids are qualified
 * with the contributing plugin (`voice.say`, `myplugin.lookup`): they are stored
 * on every node of every flow, so a duplicate throws naming both plugins and a
 * plugin's node types leave with it on uninstall. Contributions are audited
 * when registered (a bad id, a port declaration the editor cannot read) so a
 * broken node type fails at boot, attributed to its plugin.
 */
export function createFlowNodeTypeRegistry(): FlowNodeTypeRegistry {
  return createOwnedRegistry<FlowNodeTypeDefinition>({
    name: "voice.flowNodeType",
    idMode: "prefix",
    validate: ({ definition, id, owner }) => {
      if (!LOCAL_ID_PATTERN.test(definition.id)) {
        throw new Error(
          `Plugin '${owner.pluginId}': flow node type id "${definition.id}" must be lowercase letters, digits and hyphens (max 40).`,
        );
      }
      if (definition.ports.length > MAX_PORT_DECLARATIONS) {
        throw new Error(
          `Flow node type "${id}" declares more than ${MAX_PORT_DECLARATIONS} port groups.`,
        );
      }
      for (const port of definition.ports) {
        const parsed = PortDeclarationSchema.safeParse({
          ...port,
          label: resolveText(port.label),
        });
        if (!parsed.success) {
          throw new Error(
            `Flow node type "${id}" declares a port the editor cannot read: ${parsed.error.issues[0]?.message ?? "invalid"}.`,
          );
        }
      }
      if (definition.asksCaller && definition.ports.length === 0) {
        throw new Error(
          `Flow node type "${id}" asks the caller but declares no output ports.`,
        );
      }
      // The catalog entry is what the editor receives: make sure it can be built (labels, JSON Schema) now, not on the first page load.
      flowNodeTypeInfoOf({
        entry: {
          id,
          localId: definition.id,
          definition,
          ownerPluginId: owner.pluginId,
        },
      });
    },
  });
}

/**
 * The extension point implementation for ONE contributing plugin. The platform
 * wires it for every plugin that calls `register`, and the voice plugin uses
 * the very same function for its own built-in node types, so a built-in node
 * type has no path a plugin's does not.
 */
export function flowNodeTypeExtensionFor({
  registry,
  pluginId,
}: {
  registry: FlowNodeTypeRegistry;
  pluginId: string;
}): FlowNodeTypeExtensionPoint {
  return {
    register: (definition) => {
      registry.register({ owner: { pluginId }, definition });
    },
  };
}

/** Register the voice plugin's own node types through the extension point. */
export function registerBuiltInFlowNodeTypes({
  registry,
}: {
  registry: FlowNodeTypeRegistry;
}): void {
  const extension = flowNodeTypeExtensionFor({
    registry,
    pluginId: pluginMetadata.pluginId,
  });
  for (const definition of builtInFlowNodeTypes) extension.register(definition);
}

/** A registry holding the built-in node types: what providers' and flow tests run flows with. */
export function createBuiltInFlowNodeTypeRegistry(): FlowNodeTypeRegistry {
  const registry = createFlowNodeTypeRegistry();
  registerBuiltInFlowNodeTypes({ registry });
  return registry;
}
