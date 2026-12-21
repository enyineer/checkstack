import React, { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  DependencyApi,
  dependencyAccess,
  dependencyResourceTypes,
  dependencyRoutes,
  type Dependency,
  type ImpactType,
} from "@checkstack/dependency-common";
import { wantsAddForm } from "../system-hub.logic";
import { DependencyEdgeForm } from "./DependencyEdgeForm";
import type { ScopeCell } from "./HealthCheckRulesEditor";
import {
  createErrorForDraft,
  newDependencyErrors,
  scopeCellErrors,
} from "./dependencyEditor.logic";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  STATUS_WORD,
  extractErrorMessage,
  resolveRoute,
  type StatusKind,
} from "@checkstack/common";
import {
  ScopedResourcePicker,
  useResourceNames,
} from "@checkstack/auth-frontend";
import {
  cn,
  Badge,
  Button,
  CountPill,
  FormError,
  StatusGlyph,
  Label,
  LoadingSpinner,
  QueryErrorState,
} from "@checkstack/ui";
import { ImpactBadge } from "./ImpactBadge";
import { useNeighbourStatuses } from "./useNeighbourStatuses";
import {
  ArrowUpRight,
  ArrowDownRight,
  Plus,
  Trash,
  Settings2,
  Check,
  X,
  AlertTriangle,
  RotateCcw,
  MapIcon,
  GitBranch,
} from "lucide-react";
import {
  useProvenanceLock,
  useProvenanceLocks,
} from "@checkstack/gitops-frontend";

type Props = { systemId: string };

/**
 * Impact severity as a multi-encoded status pill (dot + label), driven by the
 * colorblind-safe status triad. `informational` is a neutral, non-degrading
 * signal, so it keeps the neutral secondary badge.
 */

/**
 * Dependency editor of the system hub's Dependencies tab, for managing
 * upstream/downstream dependencies. Rendered only for managers of the system
 * (see `SystemDependenciesTab`); the backend enforces access on every write.
 */
export const DependencyEditor: React.FC<Props> = ({ systemId }) => {
  const depClient = usePluginClient(DependencyApi);

  // GitOps owns the *source* system's `dependencies` extension. Edits to
  // upstream rows (this system → ...) are blocked when this system is
  // managed; downstream rows belong to other source systems and are gated
  // per-row via the bulk hook.
  const { isLocked: sourceLocked } = useProvenanceLock({
    kind: "System",
    entityId: systemId,
  });
  const { getLock: getSystemLock } = useProvenanceLocks();

  // The empty-state call to action deep-links here with `?action=add`.
  const [searchParams, setSearchParams] = useSearchParams();
  const [isAdding, setIsAddingState] = useState(() =>
    wantsAddForm({ searchParams }),
  );
  const setIsAdding = (open: boolean) => {
    setIsAddingState(open);
    if (!open && searchParams.has("action")) {
      const next = new URLSearchParams(searchParams);
      next.delete("action");
      setSearchParams(next, { replace: true });
    }
  };
  const [selectedTargetId, setSelectedTargetId] = useState<
    string | undefined
  >();
  const [createAttempted, setCreateAttempted] = useState(false);
  const [selectedImpactType, setSelectedImpactType] =
    useState<ImpactType>("degraded");
  const [selectedTransitive, setSelectedTransitive] = useState(false);
  const [selectedHealthCheckRules, setSelectedHealthCheckRules] = useState<
    ScopeCell[]
  >([]);

  // Fetch dependencies for this system
  const depsRead = depClient.listSystemDependencies.useGatedQuery(
    { systemId, direction: "both" },
    { enabled: !!systemId },
  );
  // The rows and the "none configured" line render only from a ready read;
  // a failed read shows an error instead (see below).
  const depsData = readyData(depsRead);
  const depsLoading = depsRead.state === "loading";

  // Names of the OTHER system of each row, resolved caller-scoped (a name the
  // caller may not read falls back to the id). Never loads every system.
  const otherSystemIds = useMemo(
    () =>
      (depsData?.dependencies ?? []).map((d) =>
        d.sourceSystemId === systemId ? d.targetSystemId : d.sourceSystemId,
      ),
    [depsData, systemId],
  );
  const { names: systemNameMap } = useResourceNames({
    resourceType: catalogResourceTypes.system,
    ids: otherSystemIds,
  });

  // Live status of the OTHER system of each row (same model as the rail).
  const neighbourStatuses = useNeighbourStatuses({
    systemIds: otherSystemIds,
    enabled: depsRead.state === "ready",
  });

  // An edge connects TWO systems and inherits access through both: it is
  // created and changed with the Editor role on the source AND the target. The
  // target picker offers only systems the caller may manage (server-side), and
  // each row is gated on exactly what the backend will accept.
  const accessApi = useApi(accessApiRef);
  const edgeIds = useMemo(
    () => (depsData?.dependencies ?? []).map((d) => d.id),
    [depsData],
  );
  const { canAccess: canChangeEdge } = accessApi.useResourceAccess({
    accessRule: dependencyAccess.dependency.manage,
    objectType: dependencyResourceTypes.dependency,
    resourceIds: edgeIds,
  });

  const createMutation = depClient.createDependency.useMutation({
    onSuccess: () => {
      setIsAdding(false);
      setSelectedTargetId(undefined);
      setSelectedHealthCheckRules([]);
      setCreateAttempted(false);
    },
  });

  const deleteMutation = depClient.deleteDependency.useMutation();

  const updateMutation = depClient.updateDependency.useMutation();

  const createErrors = newDependencyErrors({
    targetSystemId: selectedTargetId,
    cells: selectedHealthCheckRules,
  });

  const handleCreate = () => {
    // Never a silent no-op: an incomplete draft reveals its inline errors.
    setCreateAttempted(true);
    if (!systemId || !selectedTargetId || createErrors.scope) return;
    createMutation.mutate({
      sourceSystemId: systemId,
      targetSystemId: selectedTargetId,
      impactType: selectedImpactType,
      transitive: selectedTransitive,
      healthCheckRules:
        selectedHealthCheckRules.length > 0
          ? selectedHealthCheckRules
          : undefined,
    });
  };

  const handleDelete = (dep: Dependency) => {
    // Edges are authorized (and owned) by their SOURCE system, so the
    // downstream rows ("Depended by") must name the other system.
    deleteMutation.mutate({ id: dep.id, systemId: dep.sourceSystemId });
  };

  const handleUpdate = ({
    dep,
    impactType,
    transitive,
    healthCheckRules,
  }: {
    dep: Dependency;
    impactType: ImpactType;
    transitive: boolean;
    healthCheckRules?: ScopeCell[];
  }) => {
    updateMutation.mutate({
      id: dep.id,
      systemId: dep.sourceSystemId,
      impactType,
      transitive,
      healthCheckRules,
    });
  };

  if (!systemId) return;

  const dependencies = depsData?.dependencies ?? [];
  const upstreamDeps = dependencies.filter(
    (d) => d.sourceSystemId === systemId,
  );
  const downstreamDeps = dependencies.filter(
    (d) => d.targetSystemId === systemId,
  );

  // Never offered as a target: this system and the ones it already depends on.
  const excludedTargetIds = [
    systemId,
    ...upstreamDeps.map((d) => d.targetSystemId),
  ];
  const targetError = createAttempted ? createErrors.target : undefined;
  const createError = createErrorForDraft({
    error: createMutation.error,
    submittedTargetId: createMutation.variables?.targetSystemId,
    currentTargetId: selectedTargetId,
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label className="flex items-center gap-2">
          Dependencies
          {sourceLocked && (
            <span
              className="inline-flex items-center gap-1 text-xs font-normal text-primary"
              title="Managed by GitOps - edit the source YAML"
            >
              <GitBranch className="h-3 w-3" />
              GitOps
            </span>
          )}
        </Label>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setIsAdding(!isAdding)}
          disabled={sourceLocked}
          title={
            sourceLocked
              ? "Managed by GitOps - declare dependencies in the System's YAML"
              : undefined
          }
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          Add
        </Button>
      </div>

      {depsLoading && (
        <div className="flex justify-center p-3">
          <LoadingSpinner />
        </div>
      )}

      {depsRead.state === "error" && (
        <QueryErrorState
          error={depsRead.error}
          resource="dependencies"
          onRetry={() => void depsRead.refetch()}
        />
      )}

      {/* Add dependency form */}
      {isAdding && !sourceLocked && (
        <div className="p-3 rounded-lg border border-border bg-surface-inset space-y-3">
          <div className="space-y-2">
            <Label htmlFor="dependency-target" required>
              Depends on (upstream)
            </Label>
            <ScopedResourcePicker
              id="dependency-target"
              resourceType={catalogResourceTypes.system}
              action="manage"
              noun="system"
              excludeIds={excludedTargetIds}
              value={selectedTargetId}
              onChange={setSelectedTargetId}
              invalid={Boolean(targetError)}
              aria-describedby={
                targetError ? "dependency-target-error" : undefined
              }
            />
            <FormError id="dependency-target-error" className="text-xs">
              {targetError}
            </FormError>
          </div>
          <DependencyEdgeForm
            impactType={selectedImpactType}
            onImpactTypeChange={setSelectedImpactType}
            transitive={selectedTransitive}
            onTransitiveChange={setSelectedTransitive}
            targetSystemId={selectedTargetId ?? ""}
            healthCheckRules={selectedHealthCheckRules}
            onHealthCheckRulesChange={setSelectedHealthCheckRules}
          />
          {createError && <CycleErrorDisplay error={createError} />}
          <div className="flex gap-2 justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsAdding(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleCreate}
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Creating..." : "Create"}
            </Button>
          </div>
        </div>
      )}

      {/* Upstream dependencies */}
      {upstreamDeps.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-2">
            <ArrowUpRight className="h-4 w-4" />
            <span>Depends on</span>
            <CountPill total={upstreamDeps.length} />
          </h4>
          <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {upstreamDeps.map((dep) => (
              <DependencyRow
                key={dep.id}
                dependency={dep}
                systemName={
                  systemNameMap.get(dep.targetSystemId) ?? "Unknown system"
                }
                direction="upstream"
                status={neighbourStatuses.get(dep.targetSystemId)}
                onDelete={() => handleDelete(dep)}
                onUpdate={handleUpdate}
                isUpdating={updateMutation.isPending}
                updateError={
                  updateMutation.variables?.id === dep.id
                    ? updateMutation.error
                    : null
                }
                isLocked={sourceLocked}
                isReadOnly={!canChangeEdge(dep.id)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Downstream dependencies */}
      {downstreamDeps.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-muted-foreground mb-2 flex items-center gap-2">
            <ArrowDownRight className="h-4 w-4" />
            <span>Used by</span>
            <CountPill total={downstreamDeps.length} />
          </h4>
          <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {downstreamDeps.map((dep) => {
              // The "source" of a downstream edge is *another* system —
              // its lock is what governs editability.
              const otherSourceLocked = getSystemLock({
                kind: "System",
                entityId: dep.sourceSystemId,
              }).isLocked;
              return (
                <DependencyRow
                  key={dep.id}
                  dependency={dep}
                  systemName={
                    systemNameMap.get(dep.sourceSystemId) ?? "Unknown system"
                  }
                  direction="downstream"
                  status={neighbourStatuses.get(dep.sourceSystemId)}
                  onDelete={() => handleDelete(dep)}
                  onUpdate={handleUpdate}
                  isUpdating={updateMutation.isPending}
                  updateError={
                    updateMutation.variables?.id === dep.id
                      ? updateMutation.error
                      : null
                  }
                  isLocked={otherSourceLocked}
                  isReadOnly={!canChangeEdge(dep.id)}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Empty state */}
      {depsRead.state === "ready" && dependencies.length === 0 && !isAdding && (
        <p className="text-sm text-muted-foreground text-center py-2">
          No dependencies configured.
        </p>
      )}

      {/* Dependency Map link */}
      <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-inset p-2.5">
        <MapIcon className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
        <p className="text-xs text-muted-foreground">
          See all dependencies on the{" "}
          <Link
            to={resolveRoute(dependencyRoutes.routes.map)}
            className="text-primary underline underline-offset-2 hover:text-primary/80"
          >
            Dependency map
          </Link>
          .
        </p>
      </div>
    </div>
  );
};

// =============================================================================
// Sub-component
// =============================================================================

function DependencyRow({
  dependency,
  systemName,
  direction,
  status,
  onDelete,
  onUpdate,
  isUpdating,
  updateError,
  isLocked = false,
  isReadOnly = false,
}: {
  dependency: Dependency;
  systemName: string;
  direction: "upstream" | "downstream";
  /** The other system's real status (never the impact); undefined while unknown. */
  status?: StatusKind | null;
  onDelete: () => void;
  onUpdate: (args: {
    dep: Dependency;
    impactType: ImpactType;
    transitive: boolean;
    healthCheckRules?: ScopeCell[];
  }) => void;
  isUpdating: boolean;
  /** The last failed save of THIS row, shown inline. */
  updateError: Error | null;
  /** When true, the source system of this edge is GitOps-managed. */
  isLocked?: boolean;
  /**
   * The caller lacks the Editor role on one of the edge's two systems (or the
   * global dependency rule): the row is shown but cannot be changed.
   */
  isReadOnly?: boolean;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [editImpact, setEditImpact] = useState<ImpactType>(
    dependency.impactType,
  );
  const [editTransitive, setEditTransitive] = useState(dependency.transitive);
  const [editHealthCheckRules, setEditHealthCheckRules] = useState<ScopeCell[]>(
    dependency.healthCheckRules?.map((r) => ({
      healthCheckId: r.healthCheckId,
      environmentId: r.environmentId,
      overrideImpactType: r.overrideImpactType,
    })) ?? [],
  );

  const editScopeErrors = scopeCellErrors({ cells: editHealthCheckRules });
  const [saveAttempted, setSaveAttempted] = useState(false);

  const handleSave = () => {
    setSaveAttempted(true);
    // Duplicate scope rows are flagged inline on the row; nothing is sent.
    if (editScopeErrors.size > 0) return;
    onUpdate({
      dep: dependency,
      impactType: editImpact,
      transitive: editTransitive,
      healthCheckRules:
        editHealthCheckRules.length > 0 ? editHealthCheckRules : [],
    });
    setIsEditing(false);
  };

  const handleCancel = () => {
    setEditImpact(dependency.impactType);
    setEditTransitive(dependency.transitive);
    setEditHealthCheckRules(
      dependency.healthCheckRules?.map((r) => ({
        healthCheckId: r.healthCheckId,
        environmentId: r.environmentId,
        overrideImpactType: r.overrideImpactType,
      })) ?? [],
    );
    setSaveAttempted(false);
    setIsEditing(false);
  };

  if (isEditing && !isLocked && !isReadOnly) {
    return (
      <div className="p-3 rounded-lg border border-primary/30 bg-surface-inset space-y-3">
        <div className="flex items-center gap-2">
          {direction === "upstream" ? (
            <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ArrowDownRight className="h-4 w-4 text-muted-foreground" />
          )}
          <span className="text-sm font-medium">{systemName}</span>
          {dependency.label && (
            <span className="text-xs text-muted-foreground">
              ({dependency.label})
            </span>
          )}
        </div>
        <DependencyEdgeForm
          impactType={editImpact}
          onImpactTypeChange={setEditImpact}
          transitive={editTransitive}
          onTransitiveChange={setEditTransitive}
          targetSystemId={dependency.targetSystemId}
          healthCheckRules={editHealthCheckRules}
          onHealthCheckRulesChange={setEditHealthCheckRules}
        />
        <FormError className="text-xs">
          {saveAttempted && editScopeErrors.size > 0
            ? "Fix the duplicate scope rows."
            : undefined}
        </FormError>
        {updateError && <CycleErrorDisplay error={updateError} />}
        <div className="flex gap-2 justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleCancel}
          >
            <X className="h-3.5 w-3.5 mr-1" />
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={isUpdating}
          >
            <Check className="h-3.5 w-3.5 mr-1" />
            {isUpdating ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    );
  }

  const interactive = !isLocked && !isReadOnly;
  const readOnlyTitle =
    "You need the Editor role on both systems of this dependency to change it";
  return (
    <div
      className={cn(
        "relative flex items-center justify-between gap-2 py-2 pl-3 pr-2 transition-colors",
        interactive && "cursor-pointer hover:bg-surface-inset",
      )}
      onClick={interactive ? () => setIsEditing(true) : undefined}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : -1}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setIsEditing(true);
              }
            }
          : undefined
      }
      title={
        isLocked ? "Managed by GitOps" : isReadOnly ? readOnlyTitle : undefined
      }
    >
      <div className="flex items-center gap-2 min-w-0">
        {direction === "upstream" ? (
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <ArrowDownRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        )}
        {isLocked && (
          <GitBranch
            className="h-3 w-3 shrink-0 text-primary"
            aria-label="Managed by GitOps"
          />
        )}
        {status && (
          <StatusGlyph status={status} label={STATUS_WORD[status]} />
        )}
        <span className="truncate text-sm font-medium">{systemName}</span>
        {dependency.label && (
          <span className="truncate text-xs text-muted-foreground">
            ({dependency.label})
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {dependency.transitive && (
          <Badge variant="outline" className="text-xs">
            <Settings2 className="h-3 w-3 mr-1" />
            Multi-hop
          </Badge>
        )}
        <ImpactBadge impactType={dependency.impactType} />
        {dependency.healthCheckRules &&
          dependency.healthCheckRules.length > 0 && (
            <Badge variant="outline" className="text-xs">
              {dependency.healthCheckRules.length} scope
              {dependency.healthCheckRules.length === 1 ? "" : "s"}
            </Badge>
          )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          disabled={isLocked || isReadOnly}
          title={
            isLocked
              ? "Managed by GitOps"
              : isReadOnly
                ? readOnlyTitle
                : undefined
          }
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <Trash className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
        </Button>
      </div>
    </div>
  );
}

// =============================================================================
// Cycle Error Display
// =============================================================================

const CYCLE_CHAIN_REGEX = /circular chain: (.+)$/;
const UUID_REGEX = /[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/gi;

function CycleErrorDisplay({ error }: { error: Error }) {
  const message = extractErrorMessage(error, "Could not save the dependency.");

  // Try to parse cycle chain from error message
  const chainMatch = CYCLE_CHAIN_REGEX.exec(message);
  const chainIds = chainMatch ? (chainMatch[1].match(UUID_REGEX) ?? []) : [];
  const { names: systemNameMap } = useResourceNames({
    resourceType: catalogResourceTypes.system,
    ids: chainIds,
  });
  if (!chainMatch) {
    // Not a cycle error — render as plain text
    return (
      <p role="alert" className="text-sm text-status-down-text">
        {message}
      </p>
    );
  }

  if (chainIds.length === 0) {
    return <p className="text-sm text-status-down-text">{message}</p>;
  }

  const chainNames = chainIds.map(
    (id) => systemNameMap.get(id) ?? id.slice(0, 8),
  );

  return (
    <div className="rounded-lg border border-status-down/30 bg-status-down/5 p-3 space-y-2.5">
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 text-status-down-text shrink-0" />
        <p className="text-sm font-medium text-status-down-text">
          Circular dependency detected
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        This dependency would create a cycle. Systems cannot transitively depend
        on themselves.
      </p>
      <div className="flex items-center gap-1.5 flex-wrap py-1">
        {chainNames.map((name, i) => {
          const isFirst = i === 0;
          const isLast = i === chainNames.length - 1;
          // First and last are the same node (the cycle)
          const isCycleNode = isFirst || isLast;

          return (
            <React.Fragment key={`${name}-${String(i)}`}>
              <span
                className={`inline-flex items-center px-2 py-1 rounded-md text-xs font-medium border ${
                  isCycleNode
                    ? "border-status-down/40 bg-status-down/10 text-status-down-text"
                    : "border-border bg-surface-inset text-foreground"
                }`}
              >
                {isCycleNode && <RotateCcw className="h-3 w-3 mr-1 shrink-0" />}
                {name}
              </span>
              {!isLast && (
                <span className="text-muted-foreground text-xs">→</span>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
