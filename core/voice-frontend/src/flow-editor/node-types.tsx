import React from "react";
import type { PluginIcon } from "@checkstack/common";
import {
  createFlowNodeCatalog,
  flowNodeText,
  readableTemplate,
  variantOf,
  type FlowNode,
  type FlowNodeCatalog,
  type FlowNodeEditorProps,
  type FlowNodeTypeInfo,
} from "@checkstack/voice-common";

/** An editor a plugin contributed (through `FlowNodeEditorSlot`) for one node type. */
export interface FlowNodeEditorEntry {
  /** The qualified node type id the editor edits. */
  nodeTypeId: string;
  component: React.ComponentType<FlowNodeEditorProps>;
  /** A one-line description of a node of this type for its card and the outline. */
  summary?: (args: { node: FlowNode; locale: string }) => string;
}

/**
 * Everything the flow editor knows about node types, from the backend's
 * `listFlowNodeTypes` (the catalog: labels, icons, ports, defaults, JSON
 * Schema) and the editors plugins contributed to `FlowNodeEditorSlot`. No
 * component of the editor knows a node type by its id: they ask this.
 */
export interface FlowNodeTypes {
  catalog: FlowNodeCatalog;
  /** The contributed editors by node type id; a type without one is edited with the generic form. */
  editors: ReadonlyMap<string, FlowNodeEditorEntry>;
}

export function createFlowNodeTypes({
  types,
  editors = [],
}: {
  types: readonly FlowNodeTypeInfo[];
  editors?: readonly FlowNodeEditorEntry[];
}): FlowNodeTypes {
  return {
    catalog: createFlowNodeCatalog({ types }),
    editors: new Map(editors.map((editor) => [editor.nodeTypeId, editor])),
  };
}

export const FlowNodeTypesContext = React.createContext<FlowNodeTypes>(
  createFlowNodeTypes({ types: [] }),
);

export function useFlowNodeTypes(): FlowNodeTypes {
  return React.useContext(FlowNodeTypesContext);
}

/** The icon of a node: its variant's (an acknowledge action), else its type's. */
export function nodeIconName({
  node,
  nodeTypes,
}: {
  node: FlowNode;
  nodeTypes: FlowNodeTypes;
}): PluginIcon | undefined {
  const info = nodeTypes.catalog.get({ type: node.type });
  if (!info) return undefined;
  return variantOf({ info, node })?.icon ?? info.icon;
}

/**
 * How a node reads in the outline and on its card: what its node type's
 * editor says, else its first filled-in text field in the locale, else the
 * node type's label. Variables read as their names ("[problem title]"),
 * whoever wrote the summary: template syntax belongs in the text field only.
 */
export function nodeSummary(args: {
  node: FlowNode;
  locale: string;
  nodeTypes: FlowNodeTypes;
}): string {
  return readableTemplate({ template: rawSummary(args) });
}

function rawSummary({
  node,
  locale,
  nodeTypes,
}: {
  node: FlowNode;
  locale: string;
  nodeTypes: FlowNodeTypes;
}): string {
  const fromEditor = nodeTypes.editors
    .get(node.type)
    ?.summary?.({ node, locale });
  if (fromEditor !== undefined) return fromEditor;
  const info = nodeTypes.catalog.get({ type: node.type });
  if (!info) return "The plugin of this step is not installed.";
  const text = flowNodeText({ node, locale, catalog: nodeTypes.catalog });
  if (text !== "") return text;
  return info.description ?? info.label;
}
