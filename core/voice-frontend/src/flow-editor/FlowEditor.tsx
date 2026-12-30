import React from "react";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { Plus, Scan, Undo2, Workflow } from "lucide-react";
import {
  addNode,
  FlowLanguageSchema,
  autoLayout,
  connect,
  paletteItemOf,
  paletteItemsOf,
  removeNode,
  replaceNode,
  type FlowGraph,
  type FlowIssue,
  type FlowNode,
} from "@checkstack/voice-common";
import {
  Button,
  DynamicIcon,
  IconButton,
  SegmentedControl,
  cn,
  usePerformance,
  Card,
} from "@checkstack/ui";
import { FlowCanvas } from "./FlowCanvas";
import {
  FlowEditorContext,
  type FlowEditorContextValue,
} from "./FlowEditorContext";
import { FlowOutline } from "./FlowOutline";
import { IssueSummary } from "./IssueSummary";
import { NodeInspector } from "./NodeInspector";
import { NodeSheet } from "./NodeSheet";
import {
  applyDestination,
  canvasHeightOf,
  createNode,
  edgeLabelOf,
  issuesByNode,
  nodeLabelOf,
  portLabelOf,
  tapHangup,
  tapNode,
  tapPort,
  type DestinationChoice,
  type PendingConnection,
} from "./flow-editor.logic";
import {
  FlowNodeTypesContext,
  useFlowNodeTypes,
  type FlowNodeTypes,
} from "./node-types";

const PHONE_QUERY = "(max-width: 767px)";

/** True below the `md` breakpoint (768px): the same threshold as the app shell. Read synchronously so a phone never mounts the canvas. */
function useIsPhone(): boolean {
  const [phone, setPhone] = React.useState(
    () => globalThis.matchMedia?.(PHONE_QUERY).matches ?? false,
  );
  React.useEffect(() => {
    const query = globalThis.matchMedia?.(PHONE_QUERY);
    if (!query) return;
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

/** The editor sits inside page chrome (sidebars) of unknown width: side by side only when it is really wide. */
const SIDE_BY_SIDE_MIN_WIDTH = 1040;

/** Whether the element is wide enough to put the inspector beside the canvas. Stacked until measured. */
function useIsWide({
  ref,
}: {
  ref: React.RefObject<HTMLElement | null>;
}): boolean {
  const [wide, setWide] = React.useState(false);
  React.useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      setWide((entry?.contentRect.width ?? 0) >= SIDE_BY_SIDE_MIN_WIDTH);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return wide;
}

interface Actions {
  edit: (node: FlowNode) => void;
  setEntry: (args: { id: string }) => void;
  remove: (args: { id: string }) => void;
  choose: (args: {
    nodeId: string;
    port: string;
    choice: DestinationChoice;
  }) => void;
  add: (args: { item: string; near?: string }) => string | undefined;
}

/**
 * Which step was just added. Its settings do not list problems until the
 * person changed something in it, left it or pressed Create: a new step is
 * unfinished, not wrong. The card and the list of problems still say so.
 */
type SetFresh = (id: string | undefined) => void;

/** The graph edits the inspector, the palette and the outline share. */
function useActions({
  graph,
  locale,
  onChange,
  select,
  setFresh,
}: {
  graph: FlowGraph;
  /** The language of the flow: new steps start in it. */
  locale: string;
  onChange: (graph: FlowGraph) => void;
  select: (id: string | undefined) => void;
  setFresh: SetFresh;
}): Actions {
  const nodeTypes = useFlowNodeTypes();
  return {
    edit: (node) => {
      setFresh(undefined);
      onChange(replaceNode({ graph, node, catalog: nodeTypes.catalog }));
    },
    setEntry: ({ id }) => onChange({ ...graph, entryNodeId: id }),
    remove: ({ id }) => {
      const next = removeNode({ graph, id });
      onChange(next);
      select(next.nodes[0]?.id);
    },
    choose: ({ nodeId, port, choice }) => {
      const result = applyDestination({
        graph,
        nodeId,
        port,
        choice,
        nodeTypes,
        language: flowLanguageOf({ locale }),
      });
      onChange(result.graph);
      if (result.createdId) select(result.createdId);
      setFresh(result.createdId);
    },
    add: ({ item, near }) => {
      const paletteItem = paletteItemOf({
        catalog: nodeTypes.catalog,
        key: item,
      });
      if (!paletteItem) return;
      const node = createNode({
        graph,
        item: paletteItem,
        nodeTypes,
        language: flowLanguageOf({ locale }),
        ...(near ? { near } : {}),
      });
      onChange(addNode({ graph, node }));
      select(node.id);
      setFresh(node.id);
      return node.id;
    },
  };
}

const flowLanguageOf = ({ locale }: { locale: string }) =>
  FlowLanguageSchema.catch("en").parse(locale);

function InspectorFor({
  graph,
  node,
  locale,
  issues,
  actions,
  isFresh,
}: {
  graph: FlowGraph;
  node: FlowNode;
  locale: string;
  issues: readonly FlowIssue[];
  actions: Actions;
  /** The step was just added: its problems stay quiet. */
  isFresh: boolean;
}): React.ReactElement {
  return (
    <NodeInspector
      key={node.id}
      node={node}
      graph={graph}
      locale={locale}
      issues={isFresh ? [] : issues}
      isEntry={graph.entryNodeId === node.id}
      onChange={actions.edit}
      onSetEntry={() => actions.setEntry({ id: node.id })}
      onDelete={() => actions.remove({ id: node.id })}
      onChoose={({ port, choice }) =>
        actions.choose({ nodeId: node.id, port, choice })
      }
    />
  );
}

function DesktopEditor({
  graph,
  onChange,
  locale,
  issues,
  context,
  selectedId,
  select,
  pending,
  setPending,
  announce,
  freshId,
  setFresh,
}: {
  graph: FlowGraph;
  onChange: (graph: FlowGraph) => void;
  locale: string;
  issues: readonly FlowIssue[];
  context: FlowEditorContextValue;
  selectedId: string | undefined;
  select: (id: string | undefined) => void;
  pending: PendingConnection | undefined;
  setPending: (pending: PendingConnection | undefined) => void;
  announce: (message: string) => void;
  freshId: string | undefined;
  setFresh: SetFresh;
}): React.ReactElement {
  const { fitView, getNodes } = useReactFlow();
  const { isLowPower } = usePerformance();
  const nodeTypes = useFlowNodeTypes();
  // The graph before the last "Tidy up", offered back until anything else changes.
  const [tidied, setTidied] = React.useState<{
    before: FlowGraph;
    after: FlowGraph;
  }>();
  const canvasHeight = canvasHeightOf({ graph });
  const rootRef = React.useRef<HTMLDivElement>(null);
  const wide = useIsWide({ ref: rootRef });
  const actions = useActions({ graph, locale, onChange, select, setFresh });
  const selected = graph.nodes.find((node) => node.id === selectedId);
  const fit = React.useCallback(
    (options?: { nodeId?: string }) => {
      setTimeout(
        () =>
          void fitView({
            padding: options?.nodeId ? 0.6 : 0.2,
            maxZoom: 1,
            duration: isLowPower ? 0 : 300,
            ...(options?.nodeId ? { nodes: [{ id: options.nodeId }] } : {}),
          }),
        80,
      );
    },
    [fitView, isLowPower],
  );

  const addFromPalette = ({ item }: { item: string }) => {
    const paletteItem = paletteItemOf({
      catalog: nodeTypes.catalog,
      key: item,
    });
    if (!paletteItem) return;
    const node = createNode({
      graph,
      item: paletteItem,
      nodeTypes,
      language: flowLanguageOf({ locale }),
      ...(selectedId ? { near: selectedId } : {}),
    });
    const added = addNode({ graph, node });
    // An output is waiting for its target: the new node is it.
    if (pending) {
      onChange(
        connect({
          graph: added,
          nodeId: pending.nodeId,
          port: pending.port,
          to: node.id,
        }),
      );
      setPending(undefined);
      announce(
        `Added ${nodeLabelOf({ graph: added, id: node.id, locale, nodeTypes })} as the step after "${portLabelOf({ graph, ...pending, nodeTypes })}" of ${nodeLabelOf({ graph, id: pending.nodeId, locale, nodeTypes })}.`,
      );
    } else {
      onChange(added);
      announce(
        `Added ${nodeLabelOf({ graph: added, id: node.id, locale, nodeTypes })}.`,
      );
    }
    select(node.id);
    setFresh(node.id);
    // Bring the new node into view: it may sit outside the part of the canvas on screen.
    fit();
  };

  return (
    <div ref={rootRef} className="space-y-3">
      <div className="flex items-start gap-3">
        <div
          role="group"
          aria-label="Add a step"
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
        >
          <span className="mr-1 inline-flex items-center gap-1 text-sm text-muted-foreground">
            <Plus className="h-4 w-4" aria-hidden />
            Add
          </span>
          {paletteItemsOf({ catalog: nodeTypes.catalog }).map((item) => {
            return (
              <Button
                key={item.key}
                variant="secondary"
                size="sm"
                // Tight padding, so all steps fit on one line of the editor.
                className="px-2"
                title={item.help}
                aria-label={`Add step: ${item.label}`}
                onClick={() => addFromPalette({ item: item.key })}
              >
                <span aria-hidden>
                  <DynamicIcon
                    name={item.icon as never}
                    className="h-3.5 w-3.5"
                  />
                </span>
                {item.label}
              </Button>
            );
          })}
        </div>
        {/* As high as a step button, so both groups share the first line. */}
        <div className="flex h-7 shrink-0 items-center gap-1.5 [@media(pointer:coarse)]:h-11">
          {tidied?.after === graph && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange(tidied.before);
                setTidied(undefined);
                fit();
              }}
            >
              <Undo2 className="mr-1 h-3.5 w-3.5" aria-hidden />
              Undo tidy up
            </Button>
          )}
          <IconButton
            variant="secondary"
            label="Tidy up"
            icon={<Workflow aria-hidden />}
            onClick={() => {
              // Lay out with the real card heights, so rows of long texts do not collide.
              const heights = Object.fromEntries(
                getNodes().flatMap((node) =>
                  node.measured?.height
                    ? [[node.id, node.measured.height] as const]
                    : [],
                ),
              );
              const after = autoLayout({
                graph,
                catalog: nodeTypes.catalog,
                heights,
              });
              setTidied({ before: graph, after });
              onChange(after);
              fit();
            }}
          />
          <IconButton
            variant="secondary"
            label="Fit view"
            icon={<Scan aria-hidden />}
            onClick={() => fit()}
          />
        </div>
      </div>
      <div
        className={
          wide ? "grid grid-cols-[minmax(0,1fr)_22rem] gap-4" : "grid gap-4"
        }
      >
        <FlowCanvas
          graph={graph}
          selectedId={selectedId}
          pending={pending}
          onGraphChange={onChange}
          onSelect={select}
          onCancelPending={() => setPending(undefined)}
          onAddHangup={() => {
            const result = tapHangup({
              graph,
              pending,
              nodeTypes,
            });
            onChange(result.graph);
            setPending(undefined);
            if (result.createdId) select(result.createdId);
            setFresh(result.createdId);
            announce("Added Hang up as the next step.");
          }}
          onTapNode={context.onTapNode}
          className="overflow-hidden rounded-lg border border-border bg-surface-inset"
          style={{ height: canvasHeight }}
        />
        <Card
          role="region"
          aria-label="Step settings"
          className={cn("p-4", wide && "max-h-[620px] overflow-y-auto")}
        >
          {selected ? (
            <InspectorFor
              graph={graph}
              node={selected}
              locale={locale}
              issues={context.issues.get(selected.id) ?? []}
              actions={actions}
              isFresh={freshId === selected.id}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Select a step to change what it says, its keys and what happens
              next. To connect two steps, drag from the dot beside an answer to
              the next step, or select the answer and then the next step.
            </p>
          )}
        </Card>
      </div>
      <IssueSummary
        issues={issues}
        onFocusNode={({ nodeId }) => {
          select(nodeId);
          fit({ nodeId });
        }}
      />
    </div>
  );
}

function PhoneEditor({
  graph,
  onChange,
  locale,
  issues,
  context,
  select,
  freshId,
  setFresh,
}: {
  graph: FlowGraph;
  onChange: (graph: FlowGraph) => void;
  locale: string;
  issues: readonly FlowIssue[];
  context: FlowEditorContextValue;
  select: (id: string | undefined) => void;
  freshId: string | undefined;
  setFresh: SetFresh;
}): React.ReactElement {
  const [view, setView] = React.useState<"outline" | "overview">("outline");
  const [sheetId, setSheetId] = React.useState<string>();
  const nodeTypes = useFlowNodeTypes();
  const actions = useActions({
    graph,
    locale,
    onChange,
    select,
    setFresh,
  });
  const sheetNode = graph.nodes.find((node) => node.id === sheetId);
  const openNode = ({ nodeId }: { nodeId: string }) => {
    setView("outline");
    setSheetId(nodeId);
  };
  return (
    <div className="space-y-3">
      <SegmentedControl
        ariaLabel="Flow view"
        value={view}
        onValueChange={setView}
        options={[
          { value: "outline", label: "Outline" },
          { value: "overview", label: "Overview" },
        ]}
      />
      {view === "outline" ? (
        <FlowOutline
          graph={graph}
          locale={locale}
          issues={context.issues}
          onEdit={openNode}
          onChoose={({ nodeId, port, choice }) => {
            const result = applyDestination({
              graph,
              nodeId,
              port,
              choice,
              nodeTypes,
              language: flowLanguageOf({ locale }),
            });
            onChange(result.graph);
            if (result.createdId) setSheetId(result.createdId);
            setFresh(result.createdId);
          }}
          onAdd={({ item }) => {
            const id = actions.add({ item });
            if (id) setSheetId(id);
          }}
        />
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            The whole call as a picture. Pinch to zoom, drag to move around. To
            change a step, use the outline.
          </p>
          <FlowEditorContext.Provider
            value={{ ...context, readOnly: true, pending: undefined }}
          >
            <ReactFlowProvider>
              <FlowCanvas
                graph={graph}
                pending={undefined}
                onGraphChange={() => {}}
                onSelect={() => {}}
                onCancelPending={() => {}}
                onAddHangup={() => {}}
                onTapNode={() => {}}
                readOnly
                className="h-[420px] overflow-hidden rounded-lg border border-border bg-surface-inset"
              />
            </ReactFlowProvider>
          </FlowEditorContext.Provider>
        </div>
      )}
      <IssueSummary
        issues={issues}
        onFocusNode={({ nodeId }) => {
          openNode({ nodeId });
          document
            .querySelector(`#vc-node-${CSS.escape(nodeId)}`)
            ?.scrollIntoView?.({ block: "center" });
        }}
      />
      <NodeSheet
        open={sheetNode !== undefined}
        onClose={() => {
          setSheetId(undefined);
          setFresh(undefined);
        }}
        title={
          sheetNode
            ? `Edit ${nodeLabelOf({ graph, id: sheetNode.id, locale, nodeTypes })}`
            : "Edit step"
        }
      >
        {sheetNode && (
          <InspectorFor
            graph={graph}
            node={sheetNode}
            locale={locale}
            issues={context.issues.get(sheetNode.id) ?? []}
            isFresh={freshId === sheetNode.id}
            actions={{
              ...actions,
              remove: ({ id }) => {
                actions.remove({ id });
                setSheetId(undefined);
              },
            }}
          />
        )}
      </NodeSheet>
    </div>
  );
}

/**
 * The call flow editor. On a tablet or desktop (768px and up) it is a canvas
 * with an inspector; on a phone it is an outline with a picker per output and
 * a bottom sheet. Both edit the same graph through the same pure functions, and
 * neither needs a drag to wire a flow.
 */
export function FlowEditor({
  graph,
  onChange,
  locale,
  issues,
  nodeTypes,
  submitAttempted = false,
}: {
  graph: FlowGraph;
  onChange: (graph: FlowGraph) => void;
  locale: string;
  /** The flow's validation errors. */
  issues: readonly FlowIssue[];
  /** The person pressed Create or Save: a step that was just added shows its problems too. */
  submitAttempted?: boolean;
  /** The node types the flow can use (palette, ports, editors): from the backend, plus the editors plugins contributed. */
  nodeTypes: FlowNodeTypes;
}): React.ReactElement {
  const phone = useIsPhone();
  const [selectedId, setSelectedId] = React.useState<string | undefined>(
    graph.entryNodeId,
  );
  const [freshStep, setFresh] = React.useState<string>();
  const freshId = submitAttempted ? undefined : freshStep;
  // Going to another step ends the quiet time of the new one.
  const select = React.useCallback((id: string | undefined) => {
    setSelectedId(id);
    setFresh((current) => (current === id ? current : undefined));
  }, []);
  const [pending, setPending] = React.useState<PendingConnection>();
  const [message, setMessage] = React.useState("");
  const issueMap = React.useMemo(() => issuesByNode({ issues }), [issues]);

  const onTapPort = React.useCallback(
    ({ nodeId, port }: { nodeId: string; port: string }) => {
      setPending((current) => tapPort({ pending: current, nodeId, port }));
      select(nodeId);
    },
    [select],
  );
  const onTapNode = React.useCallback(
    ({ nodeId }: { nodeId: string }) => {
      const result = tapNode({ graph, pending, nodeId });
      if (!result.connected) return;
      onChange(result.graph);
      setPending(undefined);
      select(pending?.nodeId);
      setMessage(
        `${pending ? edgeLabelOf({ graph, source: pending.nodeId, port: pending.port, target: nodeId, locale, nodeTypes }) : ""}: connected.`,
      );
    },
    [graph, locale, onChange, pending, nodeTypes, select],
  );

  const context = React.useMemo<FlowEditorContextValue>(
    () => ({
      graph,
      locale,
      issues: issueMap,
      pending,
      readOnly: false,
      onTapPort,
      onTapNode,
    }),
    [graph, locale, issueMap, pending, onTapPort, onTapNode],
  );

  return (
    <FlowNodeTypesContext.Provider value={nodeTypes}>
      <FlowEditorContext.Provider value={context}>
        <div
          data-testid="flow-editor"
          data-layout={phone ? "phone" : "canvas"}
          onKeyDown={(event) => {
            if (event.key === "Escape" && pending) setPending(undefined);
          }}
        >
          {phone ? (
            <PhoneEditor
              graph={graph}
              onChange={onChange}
              locale={locale}
              issues={issues}
              context={context}
              select={select}
              freshId={freshId}
              setFresh={setFresh}
            />
          ) : (
            <ReactFlowProvider>
              <DesktopEditor
                graph={graph}
                onChange={onChange}
                locale={locale}
                issues={issues}
                context={context}
                selectedId={selectedId}
                select={select}
                freshId={freshId}
                setFresh={setFresh}
                pending={pending}
                setPending={setPending}
                announce={setMessage}
              />
            </ReactFlowProvider>
          )}
          <p className="sr-only" role="status" aria-live="polite">
            {message}
          </p>
        </div>
      </FlowEditorContext.Provider>
    </FlowNodeTypesContext.Provider>
  );
}
