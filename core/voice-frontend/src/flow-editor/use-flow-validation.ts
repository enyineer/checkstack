import React from "react";
import { usePluginClient, readyData } from "@checkstack/frontend-api";
import { useDebouncedValue } from "@checkstack/ui";
import {
  VoiceApi,
  validateCallFlow,
  type FlowGraph,
  type FlowIssue,
  type FlowLanguage,
  type FlowValidation,
} from "@checkstack/voice-common";
import type { FlowNodeTypes } from "./node-types";

/** How long an edit rests before the draft is sent to the backend to be checked. */
export const VALIDATION_DEBOUNCE_MS = 350;

const keyOf = ({ issue }: { issue: FlowIssue }) =>
  `${issue.code}|${issue.nodeId ?? ""}|${issue.port ?? ""}|${issue.message}`;

/**
 * The validation of the flow being edited. Two parts, merged:
 *
 * - the STRUCTURE (connections, reachability, loops, a reachable acknowledge,
 *   template variables) is checked here, instantly, from the node types'
 *   catalog entries;
 * - each node's own CONFIGURATION is checked by its node type's schema, which
 *   exists only on the backend (a plugin's schema cannot travel to the
 *   browser): the debounced draft is sent to `validateFlow`, and the last
 *   answer stays until the next one arrives, so a problem does not blink.
 *
 * Saving is checked by the backend again, so a stale answer can never let an
 * invalid flow through.
 */
export function useFlowValidation({
  graph,
  nodeTypes,
  language = "en",
}: {
  graph: FlowGraph;
  nodeTypes: FlowNodeTypes;
  /** The language of the flow: every text must exist in it. */
  language?: FlowLanguage;
}): FlowValidation {
  const client = usePluginClient(VoiceApi);
  const local = React.useMemo(
    () => validateCallFlow({ graph, catalog: nodeTypes.catalog, language }),
    [graph, nodeTypes, language],
  );
  const settled = useDebouncedValue(graph, VALIDATION_DEBOUNCE_MS);
  const remote = client.validateFlow.useGatedQuery(
    { graph: settled, language },
    { gcTime: 0 },
  );
  // The last answer stays while the next one is on its way.
  const [server, setServer] = React.useState<FlowValidation>();
  const answer = readyData(remote);
  if (answer !== undefined && answer !== server) setServer(answer);
  return React.useMemo(() => {
    if (!server) return local;
    // The server repeats the structure checks (show every problem once) and may
    // still speak of a node the author has since deleted.
    const seen = new Set(local.errors.map((issue) => keyOf({ issue })));
    const present = new Set(graph.nodes.map((node) => node.id));
    const fresh = server.errors.filter(
      (issue) =>
        !seen.has(keyOf({ issue })) &&
        (issue.nodeId === undefined || present.has(issue.nodeId)),
    );
    const errors = [...local.errors, ...fresh];
    return { errors, warnings: local.warnings, valid: errors.length === 0 };
  }, [local, server, graph]);
}
