import React from "react";
import {
  Background,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type NodeChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { FlowGraph } from "@checkstack/voice-common";
import { connect, disconnect, removeNode } from "@checkstack/voice-common";
import { Button, usePerformance } from "@checkstack/ui";
import { FlowNodeCard, type FlowCanvasNodeType } from "./FlowNodeCard";
import { useFlowNodeTypes } from "./node-types";
import {
  moveNode,
  pendingMessage,
  toCanvasEdges,
  toCanvasNodes,
  type PendingConnection,
} from "./flow-editor.logic";

const nodeTypes = { flow: FlowNodeCard };
const FIT_VIEW_OPTIONS = { padding: 0.2, maxZoom: 1 } as const;

/**
 * The React Flow canvas of the call flow. The graph is the single source of
 * truth: nodes and edges are derived from it, and every change (drag a node,
 * drag a connection, delete) is written back as a graph edit. Tap-to-connect
 * is driven by the parent through `pending`.
 */
export function FlowCanvas({
  graph,
  selectedId,
  pending,
  onGraphChange,
  onSelect,
  onCancelPending,
  onEndHere,
  onTapNode,
  readOnly = false,
  className,
}: {
  graph: FlowGraph;
  selectedId?: string;
  pending: PendingConnection | undefined;
  onGraphChange: (graph: FlowGraph) => void;
  onSelect: (id?: string) => void;
  onCancelPending: () => void;
  onEndHere: () => void;
  onTapNode: (args: { nodeId: string }) => void;
  /** A read-only overview: no dragging, no connecting, pinch and pan only. */
  readOnly?: boolean;
  className?: string;
}): React.ReactElement {
  const { isLowPower } = usePerformance();
  const flowTypes = useFlowNodeTypes();
  const { fitView } = useReactFlow();
  const [nodes, setNodes] = React.useState<FlowCanvasNodeType[]>(() =>
    toCanvasNodes({ graph, selectedId }),
  );
  // Fit once the cards are measured: the `fitView` prop alone can run before they are (a canvas that opens later, like the phone overview).
  React.useEffect(() => {
    const timer = setTimeout(() => void fitView(FIT_VIEW_OPTIONS), 150);
    return () => clearTimeout(timer);
  }, [fitView]);
  const edges = React.useMemo(
    () => toCanvasEdges({ graph, selectedId, isLowPower }),
    [graph, selectedId, isLowPower],
  );

  // Keep React Flow's measured sizes while the graph drives positions and selection.
  React.useEffect(() => {
    setNodes((previous) =>
      toCanvasNodes({ graph, selectedId }).map((next) => {
        const existing = previous.find((candidate) => candidate.id === next.id);
        return existing
          ? { ...existing, position: next.position, selected: next.selected }
          : next;
      }),
    );
  }, [graph, selectedId]);

  const onNodesChange = React.useCallback(
    (changes: NodeChange<FlowCanvasNodeType>[]) => {
      setNodes((previous) => applyNodeChanges(changes, previous));
      let next = graph;
      for (const change of changes) {
        if (change.type === "position" && change.position) {
          next = moveNode({
            graph: next,
            id: change.id,
            position: change.position,
          });
        } else if (change.type === "select" && change.selected && !pending) {
          onSelect(change.id);
        }
      }
      if (next !== graph) onGraphChange(next);
    },
    [graph, onGraphChange, onSelect, pending],
  );

  const onConnect = React.useCallback(
    ({ source, sourceHandle, target }: Connection) => {
      if (!sourceHandle) return;
      onGraphChange(
        connect({ graph, nodeId: source, port: sourceHandle, to: target }),
      );
    },
    [graph, onGraphChange],
  );

  return (
    <div
      data-testid="flow-canvas"
      className={
        className ??
        "h-[620px] overflow-hidden rounded-lg border border-border bg-surface-inset"
      }
    >
      <ReactFlow<FlowCanvasNodeType>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onConnect={onConnect}
        onNodeClick={(_event, node) => {
          if (pending) onTapNode({ nodeId: node.id });
        }}
        onNodesDelete={(deleted) => {
          let next = graph;
          for (const node of deleted)
            next = removeNode({ graph: next, id: node.id });
          onGraphChange(next);
          onSelect(next.nodes[0]?.id);
        }}
        onEdgesDelete={(deleted) => {
          let next = graph;
          for (const edge of deleted) {
            if (edge.sourceHandle)
              next = disconnect({
                graph: next,
                nodeId: edge.source,
                port: edge.sourceHandle,
              });
          }
          onGraphChange(next);
        }}
        onPaneClick={() => {
          if (pending) onCancelPending();
          else onSelect();
        }}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        elementsSelectable={!readOnly}
        deleteKeyCode={readOnly ? null : ["Backspace", "Delete"]}
        panOnDrag
        zoomOnPinch
        fitView
        fitViewOptions={FIT_VIEW_OPTIONS}
        minZoom={0.2}
        maxZoom={1.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} size={1} className="!bg-background" />
        <Controls
          showInteractive={false}
          className="!bg-card !border-border !shadow-float [&>button]:!bg-card [&>button]:!border-border [&>button]:!text-foreground [&>button:hover]:!bg-muted"
        />
        {/* The minimap is decoration: skipped on low power devices. */}
        {!isLowPower && !readOnly && (
          <MiniMap
            className="!bg-card !border-border !shadow-float"
            nodeColor="hsl(var(--muted-foreground))"
            maskColor="hsl(var(--foreground) / 0.12)"
            style={{ width: 120, height: 80 }}
            pannable
            zoomable
          />
        )}
        {pending && !readOnly && (
          <Panel position="top-center">
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center gap-2 rounded-md border border-border-strong bg-card px-3 py-2 text-sm shadow-float"
            >
              <span>
                {pendingMessage({ graph, pending, nodeTypes: flowTypes })}
              </span>
              <Button size="sm" variant="secondary" onClick={onEndHere}>
                Hang up here
              </Button>
              <Button size="sm" variant="ghost" onClick={onCancelPending}>
                Cancel
              </Button>
            </div>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}
