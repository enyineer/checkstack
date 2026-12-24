import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  useReactFlow,
  useNodesInitialized,
  useStoreApi,
  ReactFlowProvider,
  type NodeChange,
  type Connection,
  Panel,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import {
  mergeReads,
  readyData,
  useGlobalScopeOptional,
  usePluginClient,
  wrapInSuspense,
  useApi,
  accessApiRef,
} from "@checkstack/frontend-api";
import {
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
  catalogRoutes,
} from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  healthStatusToKind,
} from "@checkstack/healthcheck-common";
import {
  TriageApi,
  resolveSystemStatus,
  verdictsFromGroups,
} from "@checkstack/triage-common";
import {
  DependencyApi,
  dependencyAlertType,
  type Dependency,
  type NodePosition,
} from "@checkstack/dependency-common";
import { FollowButton } from "@checkstack/notification-frontend";
import {
  AccessDenied,
  ActionIcon,
  Button,
  CancelButton,
  EmptyState,
  Panel as SurfacePanel,
  LoadingSpinner,
  PageLayout,
  QueryErrorState,
  useConfirm,
  useToast,
  SegmentedControl,
  useIsMobile,
  cn,
} from "@checkstack/ui";
import { Maximize2, RefreshCw, Network, Crosshair } from "lucide-react";
import type { ImpactType } from "@checkstack/dependency-common";
import { DependencyEdgeForm } from "./DependencyEdgeForm";
import type { ScopeCell } from "./HealthCheckRulesEditor";
import { useProvenanceLocks } from "@checkstack/gitops-frontend";

import {
  SystemNodeComponent,
  type SystemNode,
  type SystemNodeData,
} from "./canvas/SystemNode";
import {
  DependencyEdgeComponent,
  type DependencyEdge,
  type DependencyEdgeData,
} from "./canvas/DependencyEdge";
import { userFacingErrorText, resolveRoute, doneText, CHANGES_SAVED } from "@checkstack/common";
import { Link, useSearchParams } from "react-router";
import {
  centerLayout,
  combineStatus,
  FIT_VIEW_OPTIONS,
  layoutSaveStatusText,
  nodeStatusFromKind,
  type DependencyEdgeInput,
  type NodePositionMap,
  type SavedNodePosition,
} from "./dependencyDisplay.logic";
import {
  FIRST_VIEW_PADDING,
  READABLE_ZOOM,
  VIEW_PARAM,
  connectedSystemIds,
  dependencyListRows,
  firstViewIds,
  mapLayout,
  placedPositions,
  resetMapLayout,
  resolveView,
  type DependencyView,
} from "./dependencyMap.logic";
import { cycleSystemIds } from "./dependencyEditor.logic";
import { DependencyList } from "./DependencyList";
import { DependencyMapLegend } from "./DependencyMapLegend";
import { UnconnectedSystems } from "./UnconnectedSystems";

const nodeTypes = { system: SystemNodeComponent };
const edgeTypes = { dependency: DependencyEdgeComponent };

/** The status a box shows: its own or what a failing dependency does to it. */
const shownStatus = ({ status, derivedState }: SystemNodeData) =>
  combineStatus({ status, derivedState });

const VIEW_OPTIONS: readonly { value: DependencyView; label: string }[] = [
  { value: "map", label: "Map" },
  { value: "list", label: "List" },
];

function DependencyMapContent() {
  const isMobile = useIsMobile();
  const depClient = usePluginClient(DependencyApi);
  const catalogClient = usePluginClient(CatalogApi);
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const triageClient = usePluginClient(TriageApi);
  const globalScope = useGlobalScopeOptional();
  const { fitView } = useReactFlow();
  const store = useStoreApi();
  const nodesMeasured = useNodesInitialized();
  const [searchParams, setSearchParams] = useSearchParams();
  const view = resolveView({ param: searchParams.get(VIEW_PARAM), isMobile });
  const setView = (next: DependencyView) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set(VIEW_PARAM, next);
        return params;
      },
      { replace: true },
    );
  // Systems nothing connects stay off the map until asked for.
  const [showUnconnectedChoice, setShowUnconnected] = useState(false);
  // GitOps owns the *source* system's `dependencies` extension. We use the
  // bulk hook to gate edge mutations per edge based on the source's lock.
  const { getLock: getSystemLock } = useProvenanceLocks();
  const [nodes, setNodes, onNodesChange] = useNodesState<SystemNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<DependencyEdge>([]);
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  // Edge editor state
  const [selectedEdge, setSelectedEdge] = useState<
    | {
        id: string;
        sourceSystemId: string;
        targetSystemId: string;
        impactType: ImpactType;
        transitive: boolean;
        healthCheckRules: ScopeCell[];
      }
    | undefined
  >();

  // The system a user clicked, used as the focus for "Center on box" layout.
  const [selectedNodeId, setSelectedNodeId] = useState<string | undefined>();

  // Fetch systems
  const systemsRead = catalogClient.listSystems.useGatedQuery({});
  const systemsData = readyData(systemsRead);

  // Fetch all dependencies
  const depsRead = depClient.listDependencies.useGatedQuery();
  const depsData = readyData(depsRead);
  const refetchDeps = depsRead.refetch;
  // With no dependency at all there is nothing else to draw or to connect.
  const showUnconnected =
    showUnconnectedChoice || depsData?.dependencies.length === 0;
  // The canvas needs both; a failed or denied read never renders an empty map.
  const mapRead = mergeReads<unknown, null>({
    reads: [systemsRead, depsRead],
    combine: () => null,
  });

  // Saved layout positions are per user, so only signed-in users have any. A
  // guest (Anonymous role holding "View dependencies") gets the automatic
  // layout and no Save button.
  const accessApi = useApi(accessApiRef);
  const { isAuthenticated } = accessApi.useIsAuthenticated();
  // false-all-clear-safe: saved positions are optional; a failed read falls back to the automatic layout, never an empty map.
  const positionsRead = depClient.getNodePositions.useGatedQuery(undefined, {
    enabled: isAuthenticated,
  });
  const refetchPositions = positionsRead.refetch;
  const savedPosData = readyData(positionsRead);
  // Saved positions are optional: without them (guest, not allowed or a
  // failed read) the map uses the automatic layout.
  const posData = useMemo(
    () =>
      positionsRead.state === "loading"
        ? undefined
        : (savedPosData ?? { positions: [] }),
    [positionsRead.state, savedPosData],
  );
  const posLoading = isAuthenticated && positionsRead.state === "loading";

  // Fetch warnings for all systems
  const systemIds = useMemo(
    () => systemsData?.systems.map((s) => s.id) ?? [],
    [systemsData],
  );

  // Node warnings and statuses are enrichment: without them a box shows no
  // warning and "no data", never "healthy".
  // false-all-clear-safe: warnings only decorate boxes; a failed read shows no warning and "No data" status, never an empty map.
  const warningsRead = depClient.getBulkWarnings.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0 },
  );
  const warningsData = readyData(warningsRead);
  const refetchWarnings = warningsRead.refetch;

  // A dependency edge can only ORIGINATE from a system the user may MANAGE and
  // can only point at another system they MANAGE (the edge inherits access
  // through both). Gate the drag-to-connect source handle and the create
  // mutation on this, so users don't attempt a guaranteed-to-fail request.
  const { canAccess: canManageSystem } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: systemIds,
  });

  // Fetch real health statuses for all systems — kept fresh via SignalAutoInvalidator
  // (foreignSignals declares SYSTEM_STATUS_CHANGED on the dependency plugin).
  // false-all-clear-safe: a failed read shows "No data" on the boxes, never an empty map.
  const healthRead = healthCheckClient.getBulkSystemHealthStatus.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0 },
  );
  const healthData = readyData(healthRead);

  // The triage verdict (open incidents, breaching SLOs, ...): the same status
  // the Systems list and Home show, so a box never reads "Up" while the rest
  // of the app says "Down".
  // false-all-clear-safe: a failed read leaves the measured health (or "No data") on the boxes, never an empty map.
  const issuesRead = triageClient.getIssues.useGatedQuery(
    {
      systemIds,
      environmentId: globalScope?.environmentId ?? null,
      includeAcknowledged: true,
      includeSnoozed: true,
    },
    { enabled: systemIds.length > 0 },
  );
  const issuesData = readyData(issuesRead);
  const statusesSettled =
    healthRead.state !== "loading" && issuesRead.state !== "loading";
  const verdicts = useMemo(
    () =>
      issuesData
        ? verdictsFromGroups({ groups: issuesData.groups })
        : undefined,
    [issuesData],
  );

  // Save positions mutation
  const saveMutation = depClient.saveNodePositions.useMutation({
    onSuccess: () => {
      setHasUnsaved(false);
    },
  });

  // System name lookup
  const systemNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of systemsData?.systems ?? []) {
      map.set(s.id, s.name);
    }
    return map;
  }, [systemsData]);

  // Create dependency mutation (for drag-to-connect)
  const toast = useToast();
  const createMutation = depClient.createDependency.useMutation({
    toast: { ok: doneText({ thing: "Dependency", done: "created" }) },
    onError: (error) => {
      const names = cycleSystemIds({ error }).map(
        (id) => systemNameMap.get(id) ?? "Unknown system",
      );
      toast.error(
        names.length > 0
          ? `These systems would depend on each other in a circle: ${names.join(" → ")}`
          : userFacingErrorText({
              error,
              fallback: "Could not create the dependency.",
            }),
      );
    },
  });

  // Update dependency mutation (for edge editor)
  const updateMutation = depClient.updateDependency.useMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not update" },
    onSuccess: () => {
      setSelectedEdge(undefined);
    },
  });

  // Delete dependency mutation (for edge editor)
  const deleteMutation = depClient.deleteDependency.useMutation({
    toast: { ok: doneText({ thing: "Dependency", done: "deleted" }), fail: "Could not delete" },
    onSuccess: () => {
      setSelectedEdge(undefined);
    },
  });

  const confirm = useConfirm();
  const nameOf = (id: string) => systemNameMap.get(id) ?? "Unknown system";
  const handleDeleteEdge = async (edge: {
    id: string;
    sourceSystemId: string;
    targetSystemId: string;
  }) => {
    const confirmed = await confirm.confirmDelete({
      type: "dependency",
      name: `${nameOf(edge.sourceSystemId)} on ${nameOf(edge.targetSystemId)}`,
      loses: "Both systems stay. A failure of one no longer shows on the other.",
    });
    if (confirmed) {
      deleteMutation.mutate({ id: edge.id, systemId: edge.sourceSystemId });
    }
  };

  // Handle edge connection (drag from source handle to target handle)
  const { mutate: createDependency } = createMutation;
  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      if (connection.source === connection.target) return;

      // A dependency inherits access through BOTH systems, so creating one
      // needs the Editor role on the source AND the target. Bail out before
      // firing a request the backend is guaranteed to reject.
      if (!canManageSystem(connection.source)) {
        toast.error("You can only add dependencies from systems you manage.");
        return;
      }
      if (!canManageSystem(connection.target)) {
        toast.error(
          "You can only connect two systems you both manage: you need the Editor role on the target too.",
        );
        return;
      }

      const sourceLocked = getSystemLock({
        kind: "System",
        entityId: connection.source,
      }).isLocked;
      if (sourceLocked) {
        toast.error(
          "This system is managed in Git. Add the dependency in the repository.",
        );
        return;
      }

      createDependency({
        sourceSystemId: connection.source,
        targetSystemId: connection.target,
        impactType: "degraded",
        transitive: false,
      });
    },
    [createDependency, getSystemLock, canManageSystem, toast],
  );

  // Track node positions for saving and for preserving in-memory positions
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const savedPositionsRef = useRef<SavedNodePosition[]>([]);
  savedPositionsRef.current = posData?.positions ?? [];

  // Build nodes from systems, positions, warnings, and health data.
  // Position resolution priority:
  //   1. Current in-memory position (user may have dragged but not saved yet)
  //   2. Saved position from the backend
  //   3. Auto-layout fallback for brand-new systems with no position at all

  useEffect(() => {
    // Without the dependencies every box would be laid out as unconnected.
    if (!systemsData?.systems || !posData || !depsData) return;

    const warnings = warningsData?.warnings ?? {};
    const healthStatuses = healthData?.statuses ?? {};
    const deps = depsData.dependencies;

    // Compute per-system dependency counts
    const upstreamCountMap = new Map<string, number>();
    const downstreamCountMap = new Map<string, number>();
    for (const dep of deps) {
      upstreamCountMap.set(
        dep.sourceSystemId,
        (upstreamCountMap.get(dep.sourceSystemId) ?? 0) + 1,
      );
      downstreamCountMap.set(
        dep.targetSystemId,
        (downstreamCountMap.get(dep.targetSystemId) ?? 0) + 1,
      );
    }

    // In-memory positions (user dragged but hasn't saved) count as "placed" so
    // autoLayout never moves them - alongside the persisted saved positions.
    // Edge-aware layout: keep every placed box, arrange only new ones (a tidy
    // layered block in free space when some boxes are already placed).
    const positionMap = mapLayout({
      systemIds: systemsData.systems.map((s) => s.id),
      placed: placedPositions({
        saved: posData.positions,
        nodes: nodesRef.current,
      }),
      edges: deps.map((d) => ({
        source: d.sourceSystemId,
        target: d.targetSystemId,
      })),
    });

    const newNodes: SystemNode[] = systemsData.systems.map((system) => {
      const pos = positionMap.get(system.id) ?? { x: 0, y: 0 };

      const warning = warnings[system.id];

      // One status model: measured health plus the triage verdict. A system
      // nothing reported on is "no data", never "up".
      const healthStatus = healthStatuses[system.id];
      const selfStatus = nodeStatusFromKind({
        kind: resolveSystemStatus({
          issueStatus: verdicts?.get(system.id) ?? null,
          healthStatus: healthStatus
            ? healthStatusToKind({ status: healthStatus.status })
            : "nodata",
        }),
      });

      const nodeData: SystemNodeData = {
        label: system.name,
        systemId: system.id,
        status: selfStatus,
        derivedState: warning?.derivedState,
        upstreamCount: upstreamCountMap.get(system.id) ?? 0,
        downstreamCount: downstreamCountMap.get(system.id) ?? 0,
        // Only systems the user manages may ORIGINATE a dependency edge, so
        // only they expose an enabled outgoing (source) connection handle.
        canManage: canManageSystem(system.id),
      };

      return {
        id: system.id,
        type: "system" as const,
        position: pos,
        // Kept in the state, but not drawn.
        hidden:
          !showUnconnected &&
          !upstreamCountMap.has(system.id) &&
          !downstreamCountMap.has(system.id),
        data: nodeData,
      };
    });

    setNodes(newNodes);
  }, [
    systemsData,
    posData,
    warningsData,
    healthData,
    verdicts,
    depsData,
    canManageSystem,
    setNodes,
    showUnconnected,
  ]);

  // Build edges separately — only depends on dependency data
  useEffect(() => {
    if (!depsData?.dependencies) return;

    const newEdges: DependencyEdge[] = depsData.dependencies.map(
      (dep: Dependency) => {
        const edgeData: DependencyEdgeData = {
          impactType: dep.impactType,
          transitive: dep.transitive,
          label: dep.label,
        };

        return {
          id: dep.id,
          source: dep.sourceSystemId,
          target: dep.targetSystemId,
          type: "dependency" as const,
          animated: dep.transitive,
          // React Flow's default label reads out both ids: say it in names.
          ariaLabel: `${systemNameMap.get(dep.sourceSystemId) ?? "Unknown system"} depends on ${systemNameMap.get(dep.targetSystemId) ?? "Unknown system"}`,
          data: edgeData,
        };
      },
    );

    setEdges(newEdges);
  }, [depsData, setEdges, systemNameMap]);

  // Track node position changes for saving

  const handleNodesChange = useCallback(
    (changes: NodeChange<SystemNode>[]) => {
      onNodesChange(changes);

      // Check if any position changes happened
      const hasPositionChange = changes.some(
        (c) => c.type === "position" && c.dragging === false,
      );

      // Layout is saved per user: a guest can drag boxes but nothing persists.
      if (hasPositionChange && isAuthenticated) {
        setHasUnsaved(true);

        // Auto-save after 2 seconds of inactivity
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current);
        }
        saveTimeoutRef.current = setTimeout(() => {
          handleSave();
        }, 2000);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handleSave reads from nodesRef (always current); including it would cause infinite re-render loops via setHasUnsaved
    [onNodesChange, isAuthenticated],
  );

  // Save positions — reads from nodesRef to avoid stale closure
  const { mutate: savePositions } = saveMutation;
  const handleSave = useCallback(() => {
    const positions: NodePosition[] = placedPositions({
      saved: savedPositionsRef.current,
      nodes: nodesRef.current,
    }).map(({ systemId, x, y }) => ({
      systemId,
      x: Math.round(x),
      y: Math.round(y),
    }));

    savePositions({ positions });
  }, [savePositions]);

  // Dependency edges reduced to the (source, target) pairs the layout needs.
  const layoutEdges = useMemo<DependencyEdgeInput[]>(
    () =>
      (depsData?.dependencies ?? []).map((d) => ({
        source: d.sourceSystemId,
        target: d.targetSystemId,
      })),
    [depsData],
  );

  // Apply a freshly computed layout to every node, persist it, and refit the
  // viewport. Positions are read from the map (not the async node state) so the
  // save reflects the new layout immediately.
  const applyLayout = useCallback(
    (positionMap: NodePositionMap) => {
      setNodes((prev) =>
        prev.map((node) => {
          const pos = positionMap.get(node.id);
          return pos ? { ...node, position: pos } : node;
        }),
      );
      const positions: NodePosition[] = nodesRef.current
        .filter((node) => !node.hidden)
        .map((node) => {
          const pos = positionMap.get(node.id) ?? node.position;
          return {
            systemId: node.id,
            x: Math.round(pos.x),
            y: Math.round(pos.y),
          };
        });
      savePositions({ positions });
      // Refit once React Flow has committed the new positions.
      setTimeout(() => fitView(FIT_VIEW_OPTIONS), 50);
    },
    [setNodes, savePositions, fitView],
  );

  // Reset layout: re-run the Sugiyama arrangement for ALL boxes, overriding any
  // saved positions.
  const handleResetLayout = useCallback(() => {
    applyLayout(resetMapLayout({ systemIds, edges: layoutEdges }));
  }, [applyLayout, systemIds, layoutEdges]);

  // Center on box: rebuild the layout around the selected system.
  const handleCenterOnSelection = useCallback(() => {
    if (!selectedNodeId) return;
    applyLayout(
      centerLayout({
        focusId: selectedNodeId,
        systemIds,
        edges: layoutEdges,
      }),
    );
  }, [applyLayout, selectedNodeId, systemIds, layoutEdges]);

  // The first view, once per opened map: what fails, at a readable size.
  const firstViewDone = useRef(false);
  useEffect(() => {
    if (view === "list") {
      firstViewDone.current = false;
      return;
    }
    if (firstViewDone.current || !nodesMeasured || !statusesSettled) return;
    const { width, height } = store.getState();
    const ids = firstViewIds({
      boxes: nodes
        .filter((node) => !node.hidden)
        .map((node) => ({
          id: node.id,
          status: shownStatus(node.data),
          x: node.position.x,
          y: node.position.y,
          width: node.measured?.width ?? 0,
          height: node.measured?.height ?? 0,
        })),
      edges: layoutEdges,
      canvas: { width, height },
    });
    if (ids.length === 0) return;
    firstViewDone.current = true;
    void fitView({
      nodes: ids.map((id) => ({ id })),
      padding: FIRST_VIEW_PADDING,
      minZoom: READABLE_ZOOM,
      maxZoom: 1,
    });
  }, [view, nodesMeasured, statusesSettled, nodes, layoutEdges, store, fitView]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, []);

  const loading = mapRead.state === "loading" || posLoading;

  if (loading) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center">
        <LoadingSpinner />
      </div>
    );
  }
  if (mapRead.state === "denied" || mapRead.state === "idle") {
    return <AccessDenied />;
  }
  if (mapRead.state === "error") {
    return (
      <QueryErrorState
        error={mapRead.error}
        resource="the dependency map"
        onRetry={() => void mapRead.refetch()}
      />
    );
  }

  // No systems at all: nothing to map, say so and point at the first step.
  // (The toolbar and minimap are not drawn over an empty canvas.)
  if ((systemsData?.systems.length ?? 0) === 0) {
    return (
      <EmptyState
        icon={<Network className="h-10 w-10" />}
        title="No systems to map yet"
        description="The map shows how your systems depend on each other. Create systems first, then link them from a system's Dependencies tab."
        actions={
          <Button asChild>
            <Link to={resolveRoute(catalogRoutes.routes.createSystem)}>
              New system
            </Link>
          </Button>
        }
      />
    );
  }
  const hasNoDependencies = (depsData?.dependencies.length ?? 0) === 0;
  const connectedIds = connectedSystemIds({ edges: layoutEdges });
  const unconnected = (systemsData?.systems ?? [])
    .filter((system) => !connectedIds.has(system.id))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  const viewSwitch = (
    <SegmentedControl
      ariaLabel="View"
      size="sm"
      options={VIEW_OPTIONS}
      value={view}
      onValueChange={setView}
    />
  );

  if (view === "list") {
    return (
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        {viewSwitch}
        {hasNoDependencies ? (
          <p className="text-sm text-muted-foreground">No dependencies yet</p>
        ) : (
          <DependencyList
            rows={dependencyListRows({
              systems: nodes.map((node) => ({
                id: node.id,
                name: node.data.label,
                status: shownStatus(node.data),
              })),
              edges: layoutEdges,
            })}
            nameOf={nameOf}
          />
        )}
        <UnconnectedSystems systems={unconnected} canManage={canManageSystem} />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
      {/* The toolbar sits above the canvas so it never covers a box (UX
          critic M7). Layout saves on its own: a status, no Save button. */}
      <div className="flex flex-wrap items-center gap-2">
        {viewSwitch}
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            void refetchDeps();
            void refetchWarnings();
            if (isAuthenticated) void refetchPositions();
          }}
        >
          <RefreshCw className="h-4 w-4 mr-1" />
          Refresh
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => fitView(FIT_VIEW_OPTIONS)}
        >
          <Maximize2 className="h-4 w-4 mr-1" />
          Fit
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleCenterOnSelection}
          disabled={!selectedNodeId}
          title={
            selectedNodeId
              ? `Rebuild the layout around ${
                  systemNameMap.get(selectedNodeId) ?? "the selected system"
                }`
              : "Select a system, then center the layout on it"
          }
        >
          <Crosshair className="h-4 w-4 mr-1" />
          Center on system
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleResetLayout}
          title="Arrange all systems automatically"
        >
          <Network className="h-4 w-4 mr-1" />
          Reset layout
        </Button>
        {isAuthenticated && (
          <span
            className="ml-auto text-xs text-muted-foreground"
            aria-live="polite"
          >
            {layoutSaveStatusText({
              saving: saveMutation.isPending,
              unsaved: hasUnsaved,
            })}
          </span>
        )}
      </div>
      <div className="min-h-80 flex-1 rounded-lg border border-border overflow-hidden bg-surface-inset">
        <ReactFlow<SystemNode, DependencyEdge>
          nodes={nodes}
          edges={edges}
          onNodesChange={handleNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onEdgeClick={(_event, edge) => {
            const dep = depsData?.dependencies.find((d) => d.id === edge.id);
            if (dep) {
              setSelectedEdge({
                id: dep.id,
                sourceSystemId: dep.sourceSystemId,
                targetSystemId: dep.targetSystemId,
                impactType: dep.impactType,
                transitive: dep.transitive,
                healthCheckRules:
                  dep.healthCheckRules?.map((r) => ({
                    healthCheckId: r.healthCheckId,
                    environmentId: r.environmentId,
                    overrideImpactType: r.overrideImpactType,
                  })) ?? [],
              });
            }
          }}
          onNodeClick={(_event, node) => setSelectedNodeId(node.id)}
          onPaneClick={() => {
            setSelectedEdge(undefined);
            setSelectedNodeId(undefined);
          }}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          minZoom={0.2}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
          defaultEdgeOptions={{
            type: "dependency",
          }}
        >
          <Background gap={20} size={1} className="!bg-background" />
          <Controls
            showInteractive={false}
            className="!bg-card !border-border !shadow-float [&>button]:!bg-card [&>button]:!border-border [&>button]:!text-foreground [&>button:hover]:!bg-muted"
          />
          {/* No minimap on a phone: it would cover half the canvas. */}
          {!isMobile && (
            <MiniMap
              className="!bg-card !border-border !shadow-float"
              nodeColor={(n) => {
                const data = n.data as SystemNodeData;
                const status = shownStatus(data);
                if (status === "down") return "hsl(var(--status-down))";
                if (status === "degraded") return "hsl(var(--status-degraded))";
                if (status === "nodata") return "hsl(var(--muted-foreground))";
                return "hsl(var(--status-up))";
              }}
              maskColor="hsl(var(--background) / 0.7)"
            />
          )}

          {hasNoDependencies && (
            <Panel position="top-center">
              <p className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground shadow-float">
                No dependencies yet. Drag from the dot on the right of a system
                to another one, or add one from a system's Dependencies tab.
              </p>
            </Panel>
          )}

          {/* Edge editor panel */}
          {selectedEdge &&
            (() => {
              const edgeSourceLocked = getSystemLock({
                kind: "System",
                entityId: selectedEdge.sourceSystemId,
              }).isLocked;
              return (
                <Panel position="top-left">
                  <SurfacePanel
                    padding="lg"
                    className={cn(
                      "shadow-float w-[calc(100vw-2rem)] sm:w-72 space-y-3",
                    )}
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        {edgeSourceLocked
                          ? "Dependency"
                          : "Edit dependency"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {systemNameMap.get(selectedEdge.sourceSystemId) ??
                          "Unknown system"}
                        {" depends on "}
                        {systemNameMap.get(selectedEdge.targetSystemId) ??
                          "Unknown system"}
                      </p>
                      {edgeSourceLocked && (
                        <p className="text-xs text-warning">
                          Managed in Git. Change it in the repository.
                        </p>
                      )}
                    </div>
                    <DependencyEdgeForm
                      impactType={selectedEdge.impactType}
                      onImpactTypeChange={(impactType) =>
                        setSelectedEdge({ ...selectedEdge, impactType })
                      }
                      transitive={selectedEdge.transitive}
                      onTransitiveChange={(transitive) =>
                        setSelectedEdge({ ...selectedEdge, transitive })
                      }
                      targetSystemId={selectedEdge.targetSystemId}
                      healthCheckRules={selectedEdge.healthCheckRules}
                      onHealthCheckRulesChange={(rules) =>
                        setSelectedEdge({
                          ...selectedEdge,
                          healthCheckRules: rules,
                        })
                      }
                      compact
                    />
                    <div className="flex gap-2 justify-between">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() => void handleDeleteEdge(selectedEdge)}
                        disabled={deleteMutation.isPending || edgeSourceLocked}
                        title={
                          edgeSourceLocked ? "Managed in Git. Change it in the repository." : undefined
                        }
                      >
                        <ActionIcon kind="delete" className="h-3.5 w-3.5 mr-1" />
                        Delete
                      </Button>
                      <div className="flex gap-2">
                        <CancelButton
                          size="sm"
                          onClick={() => setSelectedEdge(undefined)}
                        >
                          {edgeSourceLocked ? "Close" : "Cancel"}
                        </CancelButton>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            updateMutation.mutate({
                              id: selectedEdge.id,
                              systemId: selectedEdge.sourceSystemId,
                              impactType: selectedEdge.impactType,
                              transitive: selectedEdge.transitive,
                              healthCheckRules:
                                selectedEdge.healthCheckRules.length > 0
                                  ? selectedEdge.healthCheckRules
                                  : [],
                            })
                          }
                          disabled={
                            updateMutation.isPending || edgeSourceLocked
                          }
                          title={
                            edgeSourceLocked ? "Managed in Git. Change it in the repository." : undefined
                          }
                        >
                          {updateMutation.isPending ? "Saving..." : "Save changes"}
                        </Button>
                      </div>
                    </div>
                  </SurfacePanel>
                </Panel>
              );
            })()}
        </ReactFlow>
      </div>
      <DependencyMapLegend />
      {!hasNoDependencies && (
        <UnconnectedSystems
          systems={unconnected}
          canManage={canManageSystem}
          mapToggle={{
            shown: showUnconnectedChoice,
            onToggle: () => {
              setShowUnconnected((shown) => !shown);
              // Refit once React Flow has drawn or removed them.
              setTimeout(() => void fitView(FIT_VIEW_OPTIONS), 50);
            },
          }}
        />
      )}
    </div>
  );
}

/**
 * Dependency Map page — standard PageLayout header (matching the GitBranch nav
 * icon), full-height so the canvas fills the viewport. Wrapped in
 * ReactFlowProvider and Suspense.
 */
const DependencyMapPageContent = () => {
  return (
    <PageLayout
      title="Dependency map"
      subtitle="How your systems depend on each other."
      fillHeight
      actions={<FollowButton everything alertType={dependencyAlertType} />}
    >
      <ReactFlowProvider>
        <DependencyMapContent />
      </ReactFlowProvider>
    </PageLayout>
  );
};

export const DependencyMapPage = wrapInSuspense(DependencyMapPageContent);
