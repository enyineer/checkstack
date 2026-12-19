import React from "react";
import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
  type Node,
} from "@xyflow/react";
import { AlertTriangle, Flag } from "lucide-react";
import {
  NODE_CARD_WIDTH,
  NODE_INPUT_OFFSET,
  nodeTitle,
  outputPortsOf,
} from "@checkstack/voice-common";
import { DynamicIcon, IdText, cn, usePerformance } from "@checkstack/ui";
import { useFocusedEdge } from "./EdgeFocusContext";
import { useFlowEditor } from "./FlowEditorContext";
import { destinationLabelOf, nodeLabelOf } from "./flow-editor.logic";
import { nodeIconName, nodeSummary, useFlowNodeTypes } from "./node-types";

export type FlowCanvasNodeType = Node<{ nodeId: string }, "flow">;

/**
 * One call-flow node as a card: its kind and what it says, then one row per
 * OUTPUT with where it goes. Each row has a drag handle on the right edge
 * and is itself a button: select an output, then select the target node.
 * Problems show on the card and on the exact output.
 */
export const FlowNodeCard = React.memo(function FlowNodeCard({
  data,
  selected,
}: NodeProps<FlowCanvasNodeType>) {
  const { graph, locale, issues, pending, readOnly, onTapPort, onTapNode } =
    useFlowEditor();
  const nodeTypes = useFlowNodeTypes();
  const { isLowPower } = usePerformance();
  const updateNodeInternals = useUpdateNodeInternals();
  const focused = useFocusedEdge();
  const node = graph.nodes.find((candidate) => candidate.id === data.nodeId);
  const ports = node ? outputPortsOf({ node, catalog: nodeTypes.catalog }) : [];
  const portsKey = ports.map((port) => port.port).join("|");
  const nodeId = node?.id;
  React.useEffect(() => {
    if (nodeId !== undefined) updateNodeInternals(nodeId);
  }, [nodeId, portsKey, updateNodeInternals]);
  if (!node) return null;

  const title = nodeTitle({ node, catalog: nodeTypes.catalog });
  const label = nodeLabelOf({ graph, id: node.id, locale, nodeTypes });
  const nodeIssues = issues.get(node.id) ?? [];
  const isEntry = graph.entryNodeId === node.id;
  const connecting = pending !== undefined && !readOnly;
  const inputFocused = focused?.targetId === node.id;

  return (
    <div
      id={`vc-node-${node.id}`}
      role="group"
      aria-label={`${label}${nodeIssues.length > 0 ? `, ${nodeIssues.length} problem${nodeIssues.length === 1 ? "" : "s"}` : ""}`}
      data-testid={`flow-node-${node.id}`}
      style={{ width: NODE_CARD_WIDTH }}
      className={cn(
        // Opaque card: the canvas backdrop must never show through the text.
        "relative rounded-lg border bg-card text-card-foreground",
        nodeIssues.length > 0 ? "border-destructive" : "border-border",
        !isLowPower && "transition-colors",
        selected && "ring-2 ring-ring ring-offset-2 ring-offset-background",
        connecting && "cursor-pointer hover:border-border-strong",
      )}
    >
      {/* The one input sits at the header, away from the output rows: every incoming edge lands here. */}
      <Handle
        type="target"
        position={Position.Left}
        aria-label={`Input of ${label}`}
        style={{ top: NODE_INPUT_OFFSET }}
        className={cn(
          "!h-3.5 !w-3.5 !rounded-[3px] !border-2",
          inputFocused
            ? "!border-link !bg-link"
            : "!border-foreground !bg-card",
        )}
      />
      <div className="flex items-start gap-2 px-3 py-2">
        <span className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden>
          <DynamicIcon
            name={nodeIconName({ node, nodeTypes })}
            className="h-4 w-4"
          />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium">{title}</span>
            <span className="font-mono text-xs text-muted-foreground">
              <IdText value={node.id} kind="key" />
            </span>
            {isEntry && (
              <span className="inline-flex items-center gap-0.5 rounded border border-border bg-surface-inset px-1 text-xs">
                <Flag className="h-3 w-3" aria-hidden />
                Start
              </span>
            )}
            {nodeIssues.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 rounded border border-destructive px-1 text-xs text-destructive"
                data-testid={`flow-node-issues-${node.id}`}
              >
                <AlertTriangle className="h-3 w-3" aria-hidden />
                {nodeIssues.length}
              </span>
            )}
          </div>
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
            {nodeSummary({ node, locale, nodeTypes })}
          </p>
        </div>
      </div>
      {connecting && (
        <div className="px-3 pb-2">
          <button
            type="button"
            className="nodrag nopan w-full rounded border border-border-strong bg-surface-inset px-2 py-1 text-xs font-medium hover:bg-muted"
            aria-label={`Connect here: send the selected output to ${label}`}
            onClick={(event) => {
              event.stopPropagation();
              onTapNode({ nodeId: node.id });
            }}
          >
            Connect here
          </button>
        </div>
      )}
      {ports.length > 0 && (
        <ul
          className="border-t border-border"
          aria-label={`Outputs of ${label}`}
        >
          {ports.map((port) => {
            const issue = nodeIssues.find(
              (candidate) => candidate.port === port.port,
            );
            const isPending =
              pending?.nodeId === node.id && pending.port === port.port;
            const rowFocused =
              focused?.sourceId === node.id && focused.port === port.port;
            const goesTo = destinationLabelOf({
              graph,
              nodeId: node.id,
              port: port.port,
              locale,
              nodeTypes,
            });
            const rowLabel = `${port.label} of ${label}: ${goesTo === "Not connected" ? "not connected" : `goes to ${goesTo}`}`;
            return (
              <li
                key={port.port}
                className={cn(
                  "relative flex items-center border-t border-border first:border-t-0",
                  rowFocused && "bg-selection",
                )}
              >
                {readOnly ? (
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-1.5 text-xs">
                    <span className="shrink-0 whitespace-nowrap">
                      {port.label}
                    </span>
                    <span
                      className="truncate text-muted-foreground"
                      title={goesTo}
                    >
                      {goesTo}
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-pressed={isPending}
                    aria-label={`${rowLabel}. Select to choose where it goes.`}
                    data-testid={`port-${node.id}-${port.port}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onTapPort({ nodeId: node.id, port: port.port });
                    }}
                    className={cn(
                      "nodrag nopan flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-1.5 pr-5 text-left text-xs hover:bg-muted",
                      isPending && "bg-muted font-medium",
                      issue && "text-destructive",
                    )}
                  >
                    <span className="shrink-0 whitespace-nowrap">
                      {port.label}
                    </span>
                    <span
                      title={goesTo}
                      className={cn(
                        "truncate",
                        issue ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {goesTo}
                    </span>
                  </button>
                )}
                <Handle
                  type="source"
                  position={Position.Right}
                  id={port.port}
                  isConnectable={!readOnly}
                  aria-label={`Drag from ${port.label} of ${label} to a node`}
                  className={cn(
                    "!h-3 !w-3 !border-2 !border-background",
                    issue
                      ? "!bg-destructive"
                      : rowFocused
                        ? "!bg-link"
                        : "!bg-foreground/70",
                    isPending && "!ring-2 !ring-ring",
                  )}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
