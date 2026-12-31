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
  usedForText,
  whichChecksText,
  edgeFormChanged,
  storedEdgeFields,
} from "./dependencyEditor.logic";
import { catalogResourceTypes, catalogRoutes } from "@checkstack/catalog-common";
import {
  STATUS_WORD,
  doneText,
  resolveRoute,
  type StatusKind,
} from "@checkstack/common";
import {
  ScopedResourcePicker,
  useResourceNames,
} from "@checkstack/auth-frontend";
import {
  cn,
  Button,
  CountPill,
  FormError,
  StatusGlyph,
  Label,
  LoadingSpinner,
  QueryErrorState,
  RefreshFailedNotice,
  Panel,
  Subheading,
  standaloneLinkClass,
  CancelButton,
  RowAction,
  RowActions,
  SaveChangesButton,
  useConfirm,
} from "@checkstack/ui";
import { ImpactChip } from "./ImpactChip";
import { DependencySaveError } from "./DependencySaveError";
import { useNeighborStatuses } from "./useNeighborStatuses";
import {
  ArrowUpRight,
  ArrowDownRight,
  Plus,
  GitBranch,
} from "lucide-react";
import {
  GIT_MANAGED_LABEL,
  GIT_MANAGED_REASON,
  useProvenanceLock,
  useProvenanceLocks,
} from "@checkstack/gitops-frontend";

type Props = { systemId: string; systemName: string };

interface DependencyEdit {
  dep: Dependency;
  impactType: ImpactType;
  transitive: boolean;
  healthCheckRules?: ScopeCell[];
  /** Runs once the server has stored the edit. */
  onSaved: () => void;
}

/**
 * Dependency editor of the system hub's Dependencies tab, for managing
 * upstream/downstream dependencies. Rendered only for managers of the system
 * (see `SystemDependenciesTab`); the backend enforces access on every write.
 */
export const DependencyEditor: React.FC<Props> = ({ systemId, systemName }) => {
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
    string | null
  >(null);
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
    // A row may be open for editing: a failed refresh keeps the list.
    { enabled: !!systemId, keepOnError: true },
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
  const neighborStatuses = useNeighborStatuses({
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
      setSelectedTargetId(null);
      setSelectedHealthCheckRules([]);
      setCreateAttempted(false);
    },
  });

  const deleteMutation = depClient.deleteDependency.useMutation({
    toast: {
      ok: doneText({ thing: "Dependency", done: "deleted" }),
      fail: "Could not delete the dependency",
    },
  });

  const updateMutation = depClient.updateDependency.useMutation({
    toast: { fail: "Could not save the dependency" },
  });

  const createErrors = newDependencyErrors({
    targetSystemId: selectedTargetId ?? undefined,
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

  const confirm = useConfirm();
  const nameOf = (id: string) =>
    id === systemId ? systemName : (systemNameMap.get(id) ?? "Unknown system");
  const handleDelete = async (dep: Dependency) => {
    const confirmed = await confirm.confirmDelete({
      type: "dependency",
      name: `${nameOf(dep.sourceSystemId)} on ${nameOf(dep.targetSystemId)}`,
      loses: "Both systems stay. A failure of one no longer shows on the other.",
    });
    if (!confirmed) return;
    // Edges are authorized (and owned) by their SOURCE system, so the
    // downstream rows ("Depended by") must name the other system.
    deleteMutation.mutate({ id: dep.id, systemId: dep.sourceSystemId });
  };

  const handleUpdate = ({
    dep,
    impactType,
    transitive,
    healthCheckRules,
    onSaved,
  }: DependencyEdit) => {
    updateMutation.mutate(
      {
        id: dep.id,
        systemId: dep.sourceSystemId,
        impactType,
        transitive,
        healthCheckRules,
      },
      { onSuccess: onSaved },
    );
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
    currentTargetId: selectedTargetId ?? undefined,
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label className="flex items-center gap-2">
          Dependencies
          {sourceLocked && <ManagedInGit />}
        </Label>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setIsAdding(!isAdding)}
          disabled={sourceLocked}
          title={
            sourceLocked
              ? GIT_MANAGED_REASON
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

      <RefreshFailedNotice read={depsRead} resource="dependencies" />

      {/* The form for a new dependency */}
      {isAdding && !sourceLocked && (
        <Panel surface="inset" className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="dependency-target" required>
              Which system does this one depend on?
            </Label>
            <ScopedResourcePicker
              id="dependency-target"
              resourceType={catalogResourceTypes.system}
              action="manage"
              noun="system"
              excludeIds={excludedTargetIds}
              value={selectedTargetId}
              onValueChange={setSelectedTargetId}
              invalid={Boolean(targetError)}
              ariaDescribedBy={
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
          {createError && <DependencySaveError error={createError} />}
          <div className="flex gap-2 justify-end">
            <CancelButton size="sm" onClick={() => setIsAdding(false)} />
            <Button
              type="button"
              size="sm"
              onClick={handleCreate}
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Creating..." : "Create dependency"}
            </Button>
          </div>
        </Panel>
      )}

      {/* Upstream dependencies */}
      {upstreamDeps.length > 0 && (
        <div>
          <Subheading
            headingLevel={4}
            variant="label"
            icon={<ArrowUpRight />}
            actions={<CountPill total={upstreamDeps.length} />}
            className="mb-2"
          >
            Depends on
          </Subheading>
          <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {upstreamDeps.map((dep) => (
              <DependencyRow
                key={dep.id}
                dependency={dep}
                systemName={
                  systemNameMap.get(dep.targetSystemId) ?? "Unknown system"
                }
                ownName={systemName}
                direction="upstream"
                status={neighborStatuses.get(dep.targetSystemId)}
                onDelete={() => void handleDelete(dep)}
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
          <Subheading
            headingLevel={4}
            variant="label"
            icon={<ArrowDownRight />}
            actions={<CountPill total={downstreamDeps.length} />}
            className="mb-2"
          >
            Used by
          </Subheading>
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
                  ownName={systemName}
                  direction="downstream"
                  status={neighborStatuses.get(dep.sourceSystemId)}
                  onDelete={() => void handleDelete(dep)}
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
          No dependencies yet
        </p>
      )}
    </div>
  );
};

// =============================================================================
// Sub-component
// =============================================================================

function DependencyRow({
  dependency,
  systemName,
  ownName,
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
  /** The system whose page this is. */
  ownName: string;
  direction: "upstream" | "downstream";
  /** The other system's real status (never the impact); undefined while unknown. */
  status?: StatusKind | null;
  onDelete: () => void;
  onUpdate: (edit: DependencyEdit) => void;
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
  const [editHealthCheckRules, setEditHealthCheckRules] = useState<ScopeCell[]>(() =>
    storedEdgeFields({ dependency }).healthCheckRules,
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
      // A refused save keeps the form open, with its message and the input.
      onSaved: () => setIsEditing(false),
    });
  };

  // Seeded when it opens: the row may have changed since it was first shown.
  const openEditor = () => {
    setEditImpact(dependency.impactType);
    setEditTransitive(dependency.transitive);
    setEditHealthCheckRules(storedEdgeFields({ dependency }).healthCheckRules);
    setSaveAttempted(false);
    setIsEditing(true);
  };

  if (isEditing && !isLocked && !isReadOnly) {
    return (
      <Panel surface="inset" className="space-y-3">
        <div className="flex items-center gap-2">
          {direction === "upstream" ? (
            <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ArrowDownRight className="h-4 w-4 text-muted-foreground" />
          )}
          <span className="text-sm font-medium">{systemName}</span>
          {dependency.label && (
            <span className="text-xs text-muted-foreground">
              {usedForText({ label: dependency.label })}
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
            ? "Two rules cover the same check. Change or remove one."
            : undefined}
        </FormError>
        {saveAttempted && updateError && <DependencySaveError error={updateError} />}
        <div className="flex gap-2 justify-end">
          <CancelButton size="sm" onClick={() => setIsEditing(false)}>
            Cancel
          </CancelButton>
          <SaveChangesButton
            size="sm"
            dirty={edgeFormChanged({
              dependency,
              form: {
                impactType: editImpact,
                transitive: editTransitive,
                healthCheckRules: editHealthCheckRules,
              },
            })}
            pending={isUpdating}
            onSave={handleSave}
          />
        </div>
      </Panel>
    );
  }

  const blockedReason = isLocked
    ? GIT_MANAGED_REASON
    : isReadOnly
      ? "You need the Editor role on both systems of this dependency to change it"
      : undefined;
  const note = [
    usedForText({ label: dependency.label }),
    whichChecksText({ count: dependency.healthCheckRules?.length ?? 0 }),
    dependency.transitive ? "Indirect failures count too" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex items-center justify-between gap-2 py-2 pl-3 pr-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2">
          {status && (
            <StatusGlyph status={status} label={STATUS_WORD[status]} />
          )}
          <Link
            to={resolveRoute(catalogRoutes.routes.systemDetail, {
              systemId:
                direction === "upstream"
                  ? dependency.targetSystemId
                  : dependency.sourceSystemId,
            })}
            className={cn("truncate text-sm font-medium", standaloneLinkClass)}
          >
            {systemName}
          </Link>
          {isLocked && <ManagedInGit />}
        </div>
        <ImpactChip
          impactType={dependency.impactType}
          direction={direction === "upstream" ? "depends-on" : "depended-on-by"}
          systemName={ownName}
          neighborName={systemName}
        />
        {note && (
          <p className="w-full text-xs text-muted-foreground">{note}</p>
        )}
      </div>
      <RowActions>
        <RowAction
          kind="edit"
          name={`dependency with ${systemName}`}
          disabled={blockedReason !== undefined}
          title={blockedReason}
          onClick={openEditor}
        />
        <RowAction
          kind="delete"
          name={`dependency with ${systemName}`}
          disabled={blockedReason !== undefined}
          title={blockedReason}
          onClick={onDelete}
        />
      </RowActions>
    </div>
  );
}

/** Marks what is changed in the repository and not here. */
function ManagedInGit() {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground"
      title={GIT_MANAGED_REASON}
    >
      <GitBranch className="size-3" aria-hidden />
      {GIT_MANAGED_LABEL}
    </span>
  );
}
