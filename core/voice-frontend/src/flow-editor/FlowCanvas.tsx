import React from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  applyNodeChanges,
  useReactFlow,
  useStore,
  type Connection,
  type NodeChange,
  type ReactFlowState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { FlowGraph } from "@checkstack/voice-common";
import { connect, disconnect, removeNode } from "@checkstack/voice-common";
import { Button, CancelButton, cn, usePerformance } from "@checkstack/ui";
import { EdgeFocusContext, type FocusedEdge } from "./EdgeFocusContext";
import { FlowNodeCard, type FlowCanvasNodeType } from "./FlowNodeCard";
import { RoutedEdge, type RoutedEdgeType } from "./RoutedEdge";
import {
  edgeIdOf,
  mergeGeometry,
  routeFlowEdges,
  type MeasuredNode,
} from "./flow-routing";
import { useFlowEditor } from "./FlowEditorContext";
import { useFlowNodeTypes } from "./node-types";
import {
  edgeLabelOf,
  moveNode,
  pendingMessage,
  toCanvasEdges,
  toCanvasNodes,
  type PendingConnection,
} from "./flow-editor.logic";

const nodeTypes = { flow: FlowNodeCard };
const edgeTypes = { routed: RoutedEdge };

const middleOf = (handle: { y: number; height: number }) =>
  Math.round((handle.y + handle.height / 2) * 2) / 2;

/** The measured cards as one string: it only changes when a card moves or resizes, so subscribers skip every other store tick. */
function selectMeasuredKey(state: ReactFlowState): string {
  const measured: MeasuredNode[] = [];
  for (const node of state.nodeLookup.values()) {
    const { width, height } = node.measured;
    if (!width || !height) continue;
    const bounds = node.internals.handleBounds;
    const ports: Record<string, number> = {};
    for (const handle of bounds?.source ?? []) {
      if (handle.id) ports[handle.id] = middleOf(handle);
    }
    const input = bounds?.target?.[0];
    if (!input) continue;
    measured.push({
      id: node.id,
      x: Math.round(node.internals.positionAbsolute.x * 2) / 2,
      y: Math.round(node.internals.positionAbsolute.y * 2) / 2,
      width,
      height,
      inputY: middleOf(input),
      ports,
    });
  }
  return JSON.stringify(measured);
}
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
  onAddHangup,
  onTapNode,
  readOnly = false,
  className,
  style,
}: {
  graph: FlowGraph;
  selectedId?: string;
  pending: PendingConnection | undefined;
  onGraphChange: (graph: FlowGraph) => void;
  onSelect: (id?: string) => void;
  onCancelPending: () => void;
  onAddHangup: () => void;
  onTapNode: (args: { nodeId: string }) => void;
  /** A read-only overview: no dragging, no connecting, pinch and pan only. */
  readOnly?: boolean;
  className?: string;
  style?: React.CSSProperties;
}): React.ReactElement {
  const { isLowPower } = usePerformance();
  const flowTypes = useFlowNodeTypes();
  const { locale } = useFlowEditor();
  const { fitView } = useReactFlow();
  const [nodes, setNodes] = React.useState<FlowCanvasNodeType[]>(() =>
    toCanvasNodes({ graph, selectedId }),
  );
  // Fit once the cards are measured: the `fitView` prop alone can run before they are (a canvas that opens later, like the phone overview).
  React.useEffect(() => {
    const timer = setTimeout(() => void fitView(FIT_VIEW_OPTIONS), 150);
    return () => clearTimeout(timer);
  }, [fitView]);
  const [hoveredEdgeId, setHoveredEdgeId] = React.useState<string>();
  const [selectedEdgeId, setSelectedEdgeId] = React.useState<string>();
  const measuredKey = React.useDeferredValue(useStore(selectMeasuredKey));
  const routes = React.useMemo(
    () =>
      routeFlowEdges({
        graph,
        geometry: mergeGeometry({
          graph,
          catalog: flowTypes.catalog,
          measured: JSON.parse(measuredKey) as MeasuredNode[],
        }),
      }),
    [graph, flowTypes.catalog, measuredKey],
  );
  const focusId = hoveredEdgeId ?? selectedEdgeId;
  const edges = React.useMemo(
    (): RoutedEdgeType[] =>
      toCanvasEdges({ graph, selectedId }).map((edge) => {
        const route = routes.get(edge.id);
        const active = edge.id === focusId;
        return {
          ...edge,
          // React Flow's default label reads out both ids: say what the line means in words.
          ariaLabel: edgeLabelOf({
            graph,
            source: edge.source,
            port: edge.sourceHandle,
            target: edge.target,
            locale,
            nodeTypes: flowTypes,
          }),
          selected: edge.id === selectedEdgeId,
          data: {
            ...edge.data,
            points: route?.points ?? [],
            loopBack: route?.loopBack ?? false,
            active,
            dimmed: focusId !== undefined && !active,
          },
        };
      }),
    [graph, selectedId, routes, focusId, selectedEdgeId, flowTypes, locale],
  );
  const focused = React.useMemo((): FocusedEdge | undefined => {
    const edge = graph.edges.find(
      (candidate) =>
        edgeIdOf({
          nodeId: candidate.from.nodeId,
          port: candidate.from.port,
        }) === focusId,
    );
    return edge
      ? { sourceId: edge.from.nodeId, port: edge.from.port, targetId: edge.to }
      : undefined;
  }, [graph.edges, focusId]);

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
      style={style}
      className={cn(
        "flex flex-col",
        className ??
          "h-[620px] overflow-hidden rounded-lg border border-border bg-surface-inset",
      )}
    >
      {/* The hint sits ABOVE the canvas, in the flow, never over it: an overlay
          covered the nodes' "Connect here" buttons while an output waited for
          its target (a click there hit the overlay's Cancel button). */}
      {pending && !readOnly && (
        <div
          role="status"
          aria-live="polite"
          data-testid="flow-pending-banner"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-strong bg-card px-3 py-2 text-sm"
        >
          <span>
            {pendingMessage({ graph, pending, locale, nodeTypes: flowTypes })}
          </span>
          <Button size="sm" variant="secondary" onClick={onAddHangup}>
            Add a hang up step
          </Button>
          <CancelButton size="sm" onClick={onCancelPending} />
        </div>
      )}
      <div className="min-h-0 flex-1">
        <EdgeFocusContext.Provider value={focused}>
          <ReactFlow<FlowCanvasNodeType, RoutedEdgeType>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onEdgeMouseEnter={(_event, edge) => setHoveredEdgeId(edge.id)}
            onEdgeMouseLeave={() => setHoveredEdgeId(undefined)}
            onEdgeClick={(_event, edge) => {
              if (!readOnly) setSelectedEdgeId(edge.id);
            }}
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
              setSelectedEdgeId(undefined);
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
              // "Fit view" is in the toolbar, with its name.
              showFitView={false}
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
          </ReactFlow>
        </EdgeFocusContext.Provider>
      </div>
    </div>
  );
}
