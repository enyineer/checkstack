import React from "react";
import {
  useSlotExtensions,
  usePluginClient,
  type GatedRead,
} from "@checkstack/frontend-api";
import {
  FlowNodeEditorSlot,
  VoiceApi,
  type FlowNodeTypeInfo,
} from "@checkstack/voice-common";
import { createFlowNodeTypes, type FlowNodeTypes } from "./node-types";

/**
 * The node types the flow editor works with: the backend's catalog
 * (`listFlowNodeTypes`: the built-in types and every plugin's) and the editors
 * plugins contributed to `FlowNodeEditorSlot`. Loading, error and denied states
 * are the read's own: an editor never opens on a half-known catalog.
 */
export function useFlowNodeTypesRead(): {
  read: GatedRead<{ nodeTypes: FlowNodeTypeInfo[] }>;
  nodeTypes: FlowNodeTypes | undefined;
} {
  const client = usePluginClient(VoiceApi);
  const read = client.listFlowNodeTypes.useGatedQuery({}, { keepOnError: true });
  const extensions = useSlotExtensions(FlowNodeEditorSlot);
  const types = read.state === "ready" ? read.data.nodeTypes : undefined;
  const nodeTypes = React.useMemo(
    () =>
      types === undefined
        ? undefined
        : createFlowNodeTypes({
            types,
            editors: extensions.flatMap((extension) =>
              extension.component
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
            ),
          }),
    [types, extensions],
  );
  return { read, nodeTypes };
}
