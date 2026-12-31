import { createFrontendPlugin } from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import {
  SAMPLE_VARIABLES,
  VOICE_NODE_CONFIG_SCHEMAS,
  VOICE_NODE_TYPES,
  builtInFlowNodeTypeInfos,
  configOf,
  createFlowNodeCatalog,
  pluginMetadata,
  renderTemplate,
  resolveLocalized,
  validateCallFlow,
  type FlowGraph,
  type FlowNodeTypeInfo,
  type VoiceNodeTypeName,
} from "@checkstack/voice-common";
import { builtInFlowNodeEditors } from "./builtin-editors";
import {
  createFlowNodeTypes,
  type FlowNodeEditorEntry,
  type FlowNodeTypes,
} from "./node-types";

/** The editors the voice plugin contributes, as the flow editor receives them from the slot. */
export const builtInEditorEntries: FlowNodeEditorEntry[] =
  builtInFlowNodeEditors.flatMap((extension) =>
    extension.component && extension.metadata
      ? [
          {
            nodeTypeId: extension.metadata.nodeTypeId,
            component: extension.component,
            ...(extension.metadata.summary
              ? { summary: extension.metadata.summary }
              : {}),
          },
        ]
      : [],
  );

/** The built-in node types with their editors, plus any extra types a test brings (a plugin's). */
export function testNodeTypes({
  extra = [],
  editors = [],
}: {
  extra?: FlowNodeTypeInfo[];
  editors?: FlowNodeEditorEntry[];
} = {}): FlowNodeTypes {
  return createFlowNodeTypes({
    types: [...builtInFlowNodeTypeInfos(), ...extra],
    editors: [...builtInEditorEntries, ...editors],
  });
}

const schemaOf = (type: string) =>
  (Object.keys(VOICE_NODE_TYPES) as VoiceNodeTypeName[])
    .filter((name) => VOICE_NODE_TYPES[name] === type)
    .map((name) => VOICE_NODE_CONFIG_SCHEMAS[name])[0];

/**
 * Stand-ins for the backend's `listFlowNodeTypes`, `validateFlow` and
 * `previewFlow`, for page tests: the catalog is the built-in node types, the
 * validation runs each node's config through the node type's own schema (as the
 * backend does) and the preview renders the first text of every node.
 */
export function mockFlowEditorRpcs({
  extra = [],
}: { extra?: FlowNodeTypeInfo[] } = {}) {
  const types = [...builtInFlowNodeTypeInfos(), ...extra];
  const catalog = createFlowNodeCatalog({ types });
  return {
    listFlowNodeTypes: async () => ({ nodeTypes: types }),
    validateFlow: async ({ graph }: { graph: FlowGraph }) => {
      const configIssues = graph.nodes.flatMap((node, index) => {
        const schema = schemaOf(node.type);
        const result = schema?.safeParse(configOf({ node }));
        return result && !result.success
          ? result.error.issues.map((issue) => ({
              nodeId: node.id,
              path: ["nodes", index, ...issue.path],
              message: issue.message,
            }))
          : [];
      });
      return validateCallFlow({ graph, catalog, configIssues });
    },
    previewFlow: async ({
      graph,
      locale,
    }: {
      graph: FlowGraph;
      locale: string;
    }) => ({
      lines: graph.nodes.map((node) => {
        const info = catalog.get({ type: node.type });
        const field = info?.textFields[0]?.field;
        const texts = field
          ? (node[field] as Record<string, string> | undefined)
          : undefined;
        return {
          stepId: node.id,
          kind: info?.label ?? node.type,
          text: renderTemplate({
            template: resolveLocalized({ text: texts, locale }),
            variables: SAMPLE_VARIABLES,
          }),
        };
      }),
    }),
  };
}

/** Put the voice plugin's own editors into the slot, like the app does when it loads the plugin. */
export function registerBuiltInEditors(): void {
  hostPluginRegistry.reset();
  hostPluginRegistry.register(
    createFrontendPlugin({
      metadata: pluginMetadata,
      extensions: [...builtInFlowNodeEditors],
    }),
  );
}
