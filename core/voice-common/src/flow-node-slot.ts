import { pluginMetadata } from "./plugin-metadata";
import { createElement, type ComponentType, type ReactElement } from "react";
import {
  createSlot,
  type ExtensionScope,
  type SlotOrdering,
} from "@checkstack/frontend-api";
import type { FlowNode } from "./call-flow";
import type { FlowNodeTypeInfo } from "./flow-node-type";

/**
 * Props of the editor a plugin contributes for one of its flow node types. The
 * flow editor renders ANY node type from its catalog entry (palette, ports,
 * a generic form made from the type's JSON Schema); a plugin only contributes
 * an editor here when the generic form is not enough. The built-in node types
 * register theirs the very same way.
 */
export interface FlowNodeEditorProps<TNode extends FlowNode = FlowNode> {
  /** The node being edited: the envelope plus the node type's configuration. */
  node: TNode;
  /** Replace the node (its output ports follow its configuration). */
  onChange: (next: TNode) => void;
  /** The language of the texts being edited. */
  locale: string;
  /** Prefix for DOM ids, unique per node. */
  idPrefix: string;
  /** The node type's catalog entry. */
  info: FlowNodeTypeInfo;
}

/** Identifies which node type a contributed editor edits. */
export interface FlowNodeEditorMetadata extends SlotOrdering {
  /** The qualified node type id, e.g. `myplugin.lookup`. */
  nodeTypeId: string;
  /** A one-line description of the node for the card and the outline ("Says: ..."). */
  summary?: (args: { node: FlowNode; locale: string }) => string;
}

/**
 * Frontend counterpart of the backend `flowNodeTypeExtensionPoint`. A plugin
 * that contributes a node TYPE on the backend may contribute its EDITOR here;
 * a node type without one is edited with the generic form. Declared by the
 * voice plugin, which stays ignorant of who contributes.
 */
export const FlowNodeEditorSlot = createSlot<
  FlowNodeEditorProps,
  FlowNodeEditorMetadata
>({ plugin: pluginMetadata, id: "flow-node-editor" });

/**
 * Declare the editor of one of your node types. Pass the LOCAL node type id
 * (the `id` you gave the backend `register`) plus your plugin's `extensionScope`; the
 * qualified id (`${pluginId}.${id}`) is computed for you, exactly like the
 * backend registry. Put the result in your frontend plugin's `extensions`.
 *
 * ```tsx
 * defineFlowNodeEditor<{ table: string }>({
 *   scope: extensionScope({ plugin: pluginMetadata }),
 *   id: "lookup",
 *   component: LookupEditor,
 *   summary: ({ node }) => `Looks up ${node.table}`,
 * });
 * ```
 *
 * The editor receives the node as stored in the editor's draft (a new node
 * starts from the node type's `defaultConfig`), typed by `TConfig`.
 */
export function defineFlowNodeEditor<
  TConfig extends Record<string, unknown> = Record<string, unknown>,
>({
  scope,
  id,
  component,
  summary,
}: {
  /** The contributing plugin's scope (`extensionScope({ plugin: pluginMetadata })`). */
  scope: ExtensionScope;
  /** Local node type id, e.g. `lookup` (qualified to `${pluginId}.lookup`). */
  id: string;
  component: ComponentType<FlowNodeEditorProps<FlowNode & TConfig>>;
  summary?: (args: { node: FlowNode & TConfig; locale: string }) => string;
}) {
  const nodeTypeId = scope.fullId(id);
  function FlowNodeEditor(props: FlowNodeEditorProps): ReactElement {
    // The draft node was created from this node type's defaults, so it has the
    // shape `TConfig` describes; the backend validates it on save.
    const typed = props as unknown as FlowNodeEditorProps<FlowNode & TConfig>;
    return createElement(component, typed);
  }
  return scope.slot(FlowNodeEditorSlot, {
    id: `${id}.editor`,
    component: FlowNodeEditor,
    metadata: {
      nodeTypeId,
      ...(summary
        ? {
            summary: ({ node, locale }: { node: FlowNode; locale: string }) =>
              summary({ node: node as FlowNode & TConfig, locale }),
          }
        : {}),
    },
  });
}
