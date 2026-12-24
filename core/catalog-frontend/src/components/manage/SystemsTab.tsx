import { useMemo, useState } from "react";
import { MANAGED_IN_GIT_TITLE, RowActionSlotCell } from "./rowActionSlots";
import {
  ActionIcon,
  Button,
  DataTable,
  type ListColumns,
  type RowActionSet,
  Skeleton,
  StatusBadge,
} from "@checkstack/ui";
import { manageRowActions } from "./manage-row-actions";
import {
  ExtensionSlot,
  useApi,
  accessApiRef,
  type ReadCoverage,
} from "@checkstack/frontend-api";
import {
  CatalogSystemActionsSlot,
  CatalogSystemBulkActionsSlot,
  SystemStateBadgesSlot,
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import {
  useProvenanceLocks,
  GitOpsSourceBadge,
} from "@checkstack/gitops-frontend";
import type { StatusKind } from "@checkstack/common";
import type { Environment, Group, System } from "../../api";
import { CatalogApi } from "../../api";
import { AssignMenu } from "./AssignMenu";
import { NoSystemsEmptyState } from "../systems/NoSystemsEmptyState";
import { MembershipChips } from "./MembershipChips";
import { CatalogBrowseDataBoundary } from "../browse/CatalogBrowseDataBoundary";

/** Stable empty group-id list: the manage systems table has no group rows. */
const NO_GROUP_IDS: string[] = [];

export interface SystemsTabProps {
  /** Systems after search/filter. */
  systems: System[];
  /** Total systems before filtering (distinguishes empty-catalog vs no-matches). */
  totalCount: number;
  /** Scope of the systems read (a team-filtered read is "you can see"). */
  scope: ReadCoverage;
  /** Whether the shared health filler is still bulk-fetching (shows a Health
   * column placeholder instead of badges popping in onto an empty cell). */
  healthLoading: boolean;
  /** The one resolved status per system (verdict + health); omitted until a health source reports. */
  resolvedStatuses?: ReadonlyMap<string, StatusKind>;
  allGroups: Group[];
  allEnvironments: Environment[];
  /** systemId -> the group ids it belongs to. */
  systemGroupMap: Map<string, string[]>;
  /** systemId -> the environment ids it's attached to. */
  systemEnvMap: Map<string, string[]>;
  onCloneSystem: (system: System) => void;
  onEditSystem: (system: System) => void;
  onDeleteSystem: (id: string) => void;
  onBulkDeleteSystems: (ids: string[]) => void;
  onAddToGroup: (systemId: string, groupId: string) => void;
  onRemoveFromGroup: (groupId: string, systemId: string) => void;
  onAddToEnvironment: (systemId: string, environmentId: string) => void;
  onRemoveFromEnvironment: (systemId: string, environmentId: string) => void;
  onClearFilters: () => void;
}

export function SystemsTab(props: SystemsTabProps): React.ReactElement {
  const {
    systems,
    totalCount,
    allGroups,
    allEnvironments,
    systemGroupMap,
    systemEnvMap,
    onCloneSystem,
    onBulkDeleteSystems,
    onAddToGroup,
    onRemoveFromGroup,
    onAddToEnvironment,
    onRemoveFromEnvironment,
  } = props;

  const [selected, setSelected] = useState<Set<string>>(new Set());

  const accessApi = useApi(accessApiRef);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: systems.map((s) => s.id),
  });
  // Creating a NEW system needs create capability (global rule or a team
  // `creator` grant) - distinct from managing an existing one. A user who only
  // manages existing systems reaches this page but must not see "Add System".
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    CatalogApi.contract.createSystem,
  );
  // One bulk provenance query for every row (instead of a per-row fan-out): the
  // returned `getLock` is a plain lookup, so it can be called from column cell
  // renderers which cannot call hooks.
  const { getLock } = useProvenanceLocks();

  // Bulk assign/delete requires MANAGE on each SYSTEM, so only manageable
  // systems are selectable (global-manage users get all). Unmanageable rows
  // have no checkbox and are excluded from "select all".
  const visibleIds = useMemo(
    () => systems.filter((s) => canAccess(s.id)).map((s) => s.id),
    [systems, canAccess],
  );

  // Every rendered row's id, handed to the CatalogSystemActionsSlot so a filler
  // (e.g. the health-check count badge) bulk-fetches per-system data for the
  // whole visible list in ONE deduped request instead of an N+1 per row. Same
  // array value for every row, so identical-input slot queries collapse to one.
  const visibleSystemIds = useMemo(() => systems.map((s) => s.id), [systems]);
  const selectedVisible = visibleIds.filter((id) => selected.has(id));

  const clearSelection = (): void => setSelected(new Set());

  const columns: ListColumns<System> = {
    status: {
      id: "health",
      width: "11rem",
      cell: (system) =>
        // Hold a placeholder until the shared health fetch settles, so the
        // status badges swap in instead of popping onto an empty cell.
        props.healthLoading ? (
          <Skeleton className="h-5 w-16 rounded" />
        ) : (
          // Wraps: four badges in one line would leave no room for the assignments.
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {props.resolvedStatuses && (
              <StatusBadge
                status={props.resolvedStatuses.get(system.id) ?? "nodata"}
                size="sm"
              />
            )}
            <ExtensionSlot
              slot={SystemStateBadgesSlot}
              context={{
                system,
                resolvedStatus: props.resolvedStatuses?.get(system.id),
                statusShown: props.resolvedStatuses !== undefined,
              }}
            />
          </div>
        ),
    },
    name: {
      text: (system) => system.name,
      width: "14rem",
      description: (system) => system.description,
      badge: (system) => {
        const { isLocked, provenance } = getLock({
          kind: "System",
          entityId: system.id,
        });
        return isLocked && provenance ? (
          <GitOpsSourceBadge provenance={provenance} />
        ) : null;
      },
    },
    facts: [
      {
        id: "groups",
        header: "Groups",
        // The one place to assign a group: never hidden, the list becomes cards instead.
        priority: "high",
        card: true,
        width: "10rem",
        cell: (system) => (
          <GroupChips
            system={system}
            canManage={canAccess(system.id)}
            isLocked={getLock({ kind: "System", entityId: system.id }).isLocked}
            allGroups={allGroups}
            assignedGroupIds={systemGroupMap.get(system.id) ?? []}
            onAddToGroup={onAddToGroup}
            onRemoveFromGroup={onRemoveFromGroup}
          />
        ),
      },
      {
        id: "environments",
        header: "Environments",
        // Like Groups: the control itself lives here.
        priority: "high",
        card: true,
        width: "10rem",
        cell: (system) => (
          <EnvChips
            system={system}
            canManage={canAccess(system.id)}
            isLocked={getLock({ kind: "System", entityId: system.id }).isLocked}
            allEnvironments={allEnvironments}
            assignedEnvIds={systemEnvMap.get(system.id) ?? []}
            onAddToEnvironment={onAddToEnvironment}
            onRemoveFromEnvironment={onRemoveFromEnvironment}
          />
        ),
      },
    ],
    actions: (system) =>
      systemActions({
        system,
        canManage: canAccess(system.id),
        canCreate,
        isLocked: getLock({ kind: "System", entityId: system.id }).isLocked,
        visibleSystemIds,
        onEdit: props.onEditSystem,
        onClone: onCloneSystem,
        onDelete: props.onDeleteSystem,
      }),
  };

  if (totalCount === 0) {
    return (
      <NoSystemsEmptyState scope={props.scope} />
    );
  }

  return (
    <div>
      {selectedVisible.length > 0 && (
        <div className="mb-3 flex items-center gap-3 rounded-md border border-border bg-muted/40 px-3 py-2">
          <span className="text-sm font-medium">
            {selectedVisible.length} selected
          </span>
          <AssignMenu
            triggerLabel="Assign selected systems to a group"
            trigger={<span>Assign to group</span>}
            items={allGroups.map((g) => ({ id: g.id, label: g.name }))}
            emptyLabel="No groups yet"
            onSelect={(groupId) => {
              for (const sysId of selectedVisible) {
                if (!systemGroupMap.get(sysId)?.includes(groupId)) {
                  onAddToGroup(sysId, groupId);
                }
              }
              clearSelection();
            }}
          />
          <AssignMenu
            triggerLabel="Attach selected systems to an environment"
            trigger={<span>Add to environment</span>}
            items={allEnvironments.map((e) => ({ id: e.id, label: e.name }))}
            emptyLabel="No environments yet"
            onSelect={(envId) => {
              for (const sysId of selectedVisible) {
                if (!systemEnvMap.get(sysId)?.includes(envId)) {
                  onAddToEnvironment(sysId, envId);
                }
              }
              clearSelection();
            }}
          />
          <ExtensionSlot
            slot={CatalogSystemBulkActionsSlot}
            context={{
              systems: selectedVisible.map((id) => ({
                id,
                name: systems.find((s) => s.id === id)?.name ?? "Unknown system",
              })),
              onDone: clearSelection,
            }}
          />
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              onBulkDeleteSystems(selectedVisible);
              clearSelection();
            }}
          >
            <ActionIcon kind="delete" className="mr-1.5 h-4 w-4" />
            Delete
          </Button>
        </div>
      )}

      {/*
       * Reuse catalog's shared badge-data boundary (the same one the browse view
       * uses) so every per-row SystemStateBadgesSlot contribution - health, SLO,
       * dependency, notification - reads its data from ONE bulk fetch per
       * provider instead of firing a per-system query per row (the Health-column
       * N+1). With no provider plugin installed it renders children unchanged.
       * The manage table has no group rows, so no group ids are surfaced.
       */}
      <CatalogBrowseDataBoundary
        systemIds={visibleSystemIds}
        groupIds={NO_GROUP_IDS}
      >
        <DataTable
          noun={{ singular: "system", plural: "systems" }}
          data={systems}
          columns={columns}
          getRowId={(system) => system.id}
          searchable={false}
          // The search sits above the tabs. "None yet" is handled above.
          narrowed
          onClearFilters={props.onClearFilters}
          defaultSort={{ columnId: "name", direction: "asc" }}
          selection={{
            selected,
            onSelectedChange: setSelected,
            canSelect: (system) => canAccess(system.id),
          }}
        />
      </CatalogBrowseDataBoundary>
    </div>
  );
}

/** A system's group memberships as a compact count-pill + add menu. */
function GroupChips({
  system,
  canManage,
  isLocked,
  allGroups,
  assignedGroupIds,
  onAddToGroup,
  onRemoveFromGroup,
}: {
  system: System;
  canManage: boolean;
  isLocked: boolean;
  allGroups: Group[];
  assignedGroupIds: string[];
  onAddToGroup: (systemId: string, groupId: string) => void;
  onRemoveFromGroup: (groupId: string, systemId: string) => void;
}): React.ReactElement {
  const assigned = allGroups
    .filter((g) => assignedGroupIds.includes(g.id))
    .map((g) => ({ id: g.id, label: g.name }));
  const available = allGroups
    .filter((g) => !assignedGroupIds.includes(g.id))
    .map((g) => ({ id: g.id, label: g.name }));
  return (
    <MembershipChips
      noun={{ one: "group", many: "groups" }}
      assigned={assigned}
      available={available}
      canAdd={canManage}
      canRemove={() => canManage}
      isLocked={isLocked}
      lockReason="Managed by GitOps"
      onAdd={(groupId) => onAddToGroup(system.id, groupId)}
      onRemove={(groupId) => onRemoveFromGroup(groupId, system.id)}
      removeLabel={(item) => `Remove ${system.name} from ${item.label}`}
      addLabel={`Add ${system.name} to a group`}
      emptyAddLabel="No more groups"
    />
  );
}

/** A system's environment memberships as a compact count-pill + attach menu. */
function EnvChips({
  system,
  canManage,
  isLocked,
  allEnvironments,
  assignedEnvIds,
  onAddToEnvironment,
  onRemoveFromEnvironment,
}: {
  system: System;
  canManage: boolean;
  /** The system's GitOps lock also freezes its environment memberships. */
  isLocked: boolean;
  allEnvironments: Environment[];
  assignedEnvIds: string[];
  onAddToEnvironment: (systemId: string, environmentId: string) => void;
  onRemoveFromEnvironment: (systemId: string, environmentId: string) => void;
}): React.ReactElement {
  const assigned = allEnvironments
    .filter((e) => assignedEnvIds.includes(e.id))
    .map((e) => ({ id: e.id, label: e.name }));
  const available = allEnvironments
    .filter((e) => !assignedEnvIds.includes(e.id))
    .map((e) => ({ id: e.id, label: e.name }));
  return (
    <MembershipChips
      noun={{ one: "environment", many: "environments" }}
      assigned={assigned}
      available={available}
      canAdd={canManage}
      canRemove={() => canManage}
      isLocked={isLocked}
      lockReason="Managed by GitOps"
      onAdd={(envId) => onAddToEnvironment(system.id, envId)}
      onRemove={(envId) => onRemoveFromEnvironment(system.id, envId)}
      removeLabel={(item) => `Remove ${system.name} from ${item.label}`}
      addLabel={`Attach ${system.name} to an environment`}
      emptyAddLabel="No more environments"
    />
  );
}

/** What can be done with a system: other plugins' buttons, edit, duplicate, delete. */
function systemActions({
  system,
  canManage,
  canCreate,
  isLocked,
  visibleSystemIds,
  onEdit,
  onClone,
  onDelete,
}: {
  system: System;
  /** Whether the current user may manage (edit/delete) this system. */
  canManage: boolean;
  /**
   * Whether the current user may CREATE systems. Duplicating writes a new
   * system, so it is gated on create - not on manage of the source. Passed down
   * from the tab rather than resolved per row: the verdict is row-independent,
   * and a hook here would cost an observer per row x filler.
   */
  canCreate: boolean;
  isLocked: boolean;
  /** Ids of every visible row, so slot fillers can bulk-fetch without N+1. */
  visibleSystemIds: string[];
  onEdit: (system: System) => void;
  onClone: (system: System) => void;
  onDelete: (id: string) => void;
}): RowActionSet {
  const lockReason = isLocked ? MANAGED_IN_GIT_TITLE : undefined;
  return manageRowActions({
    controls: (
      <RowActionSlotCell widthClass="min-w-[4.75rem]">
        <ExtensionSlot
          slot={CatalogSystemActionsSlot}
          context={{
            systemId: system.id,
            systemName: system.name,
            visibleSystemIds,
          }}
        />
      </RowActionSlotCell>
    ),
    edit: canManage
      ? { kind: "edit", disabledReason: lockReason, onClick: () => onEdit(system) }
      : undefined,
    // Duplicating reads the source and writes a NEW system, so a GitOps lock on
    // the source does not block it - the copy is not GitOps-managed.
    duplicate: canCreate
      ? { kind: "duplicate", onClick: () => onClone(system) }
      : undefined,
    remove: canManage
      ? {
          kind: "delete",
          disabledReason: lockReason,
          onClick: () => onDelete(system.id),
        }
      : undefined,
  });
}
