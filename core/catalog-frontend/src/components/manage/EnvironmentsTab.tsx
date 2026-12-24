import { useMemo, useState } from "react";
import { MANAGED_IN_GIT_TITLE, RowActionSlotCell } from "./rowActionSlots";
import { manageRowActions } from "./manage-row-actions";
import {
  ActionIcon,
  Button,
  DataTable,
  type ListColumns,
  CreateActionOwnerContext,
  EmptyState,
  useCreateActionScope,
  RowAction,
  type RowActionSet,
  NoValue,
  teamColumn,
} from "@checkstack/ui";
import {
  useProvenanceLocks,
  GitOpsSourceBadge,
} from "@checkstack/gitops-frontend";
import {
  useResourcesManagedBy,
  ResourceOwnerBadge,
  ScopeToTeamAction,
  BulkScopeToTeamAction,
} from "@checkstack/auth-frontend";
import { useApi, accessApiRef } from "@checkstack/frontend-api";
import {
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import { Plus, Boxes, Eye } from "lucide-react";
import type { Environment, System } from "../../api";
import { AssignMenu } from "./AssignMenu";
import { MembershipChips } from "./MembershipChips";
import { EnvironmentFieldsDialog } from "../EnvironmentFieldsDialog";
import { resolveEnvironmentFieldsAccess } from "../environment-access.logic";

export interface EnvironmentsTabProps {
  /** Environments after search/filter. */
  environments: Environment[];
  totalCount: number;
  allSystems: System[];
  onAddSystemToEnvironment: (systemId: string, environmentId: string) => void;
  onRemoveSystemFromEnvironment: (
    systemId: string,
    environmentId: string,
  ) => void;
  /** Attach ONE system to MANY environments in a single write (bulk assign). */
  onAttachSystemToEnvironments: (
    systemId: string,
    environmentIds: string[],
  ) => void;
  onAddEnvironment: () => void;
  onEditEnvironment: (environment: Environment) => void;
  onCloneEnvironment: (environment: Environment) => void;
  onDeleteEnvironment: (id: string) => void;
  onBulkDeleteEnvironments: (ids: string[]) => void;
  onClearFilters: () => void;
}

export function EnvironmentsTab(
  props: EnvironmentsTabProps,
): React.ReactElement {
  const { environments, totalCount, allSystems, onAddEnvironment } = props;

  const systemsById = useMemo(() => {
    const map = new Map<string, System>();
    for (const system of allSystems) map.set(system.id, system);
    return map;
  }, [allSystems]);

  // One bulk provenance query for every row; `getLock` is a plain lookup safe
  // to call from column cell renderers. GitOps-managed environments cannot be
  // edited or deleted (the backend `enforceNotGitOpsLocked` rejects both).
  const { getLock } = useProvenanceLocks();

  // `New environment` is gated on the create verdict (true for env creators AND,
  // via `alsoAcceptCreatorOf`, system creators); per-row edit/delete are gated on
  // a manage grant for THAT environment. Resolved once for the whole tab.
  const accessApi = useApi(accessApiRef);
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    CatalogApi.contract.createEnvironment,
  );
  const environmentIds = useMemo(
    () => environments.map((e) => e.id),
    [environments],
  );
  const { canAccess: canManageEnvironment } = accessApi.useResourceAccess({
    accessRule: catalogAccess.environment.manage,
    objectType: catalogResourceTypes.environment,
    resourceIds: environmentIds,
  });
  // Attaching/detaching a system to an environment is authorized per SYSTEM
  // (setSystemEnvironments is gated on catalog.system MANAGE), so only offer /
  // allow removing systems the caller manages. Resolved once for the whole tab.
  const systemIds = useMemo(() => allSystems.map((s) => s.id), [allSystems]);
  const { canAccess: canManageSystem } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: systemIds,
  });
  // Owning team per environment (batched - no per-row N+1) so each row shows who
  // may edit/delete it. Gated on `auth.teams.read` inside the hook.
  const { getOwnership } = useResourcesManagedBy({
    resourceType: catalogResourceTypes.environment,
    resourceIds: environmentIds,
  });

  // Bulk scope/assign/delete of an environment all need MANAGE on it, so only
  // manageable environments are selectable (global-manage users get all).
  // Unmanageable rows render a disabled checkbox and are excluded from "select
  // all".
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Read-only fields view for environments the caller cannot edit (see
  // `resolveEnvironmentFieldsAccess`): attaching a system needs MANAGE on the
  // SYSTEM only, so a team user may attach another team's environment and
  // must be able to read its key/value fields first.
  const [viewingEnvironment, setViewingEnvironment] = useState<
    Environment | undefined
  >();
  const selectableIds = useMemo(
    () => environments.filter((e) => canManageEnvironment(e.id)).map((e) => e.id),
    [environments, canManageEnvironment],
  );
  const selectedVisible = selectableIds.filter((id) => selected.has(id));
  const clearSelection = (): void => setSelected(new Set());
  // Systems offered in the bulk "Add system" menu. Attaching a system to an
  // environment is authorized by MANAGE on that SYSTEM, so only offer manageable
  // ones; name-sorted for a stable menu.
  const manageableSystems = useMemo(
    () =>
      allSystems
        .filter((s) => canManageSystem(s.id))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    [allSystems, canManageSystem],
  );

  const createScope = useCreateActionScope();

  const columns: ListColumns<Environment> = {
    name: {
      text: (environment) => environment.name,
      description: (environment) => environment.description,
      badge: (environment) => {
        const { isLocked, provenance } = getLock({
          kind: "Environment",
          entityId: environment.id,
        });
        return isLocked && provenance ? (
          <GitOpsSourceBadge provenance={provenance} />
        ) : null;
      },
    },
    facts: [
      {
        id: "systems",
        header: "Systems",
        priority: "medium",
        card: true,
        width: "14rem",
        cell: (environment) => {
          const { members, available } = deriveEnvironmentMembers({
            environment,
            systemsById,
            allSystems,
            canManageSystem,
          });
          return (
            <EnvironmentMembers
              environment={environment}
              members={members}
              available={available}
              canRemoveSystem={canManageSystem}
              onAddSystemToEnvironment={props.onAddSystemToEnvironment}
              onRemoveSystemFromEnvironment={props.onRemoveSystemFromEnvironment}
            />
          );
        },
      },
      {
        ...teamColumn<Environment>({
          teams: (environment) => getOwnership(environment.id)?.teamNames ?? [],
        }),
        // The badge also says whether the team owns it or looks after it.
        cell: (environment) => (
          <ResourceOwnerBadge
            ownership={getOwnership(environment.id)}
            empty={<span className="text-muted-foreground">No owning team</span>}
          />
        ),
      },
      {
        id: "fields",
        header: "Fields",
        priority: "low",
        card: true,
        width: "6rem",
        numeric: true,
        sortValue: (environment) =>
          Object.keys(environment.metadata ?? {}).length,
        // Fields withheld by the server (caller cannot attach) are not "0".
        cell: (environment) =>
          environment.fieldsHidden ? (
            <span title="You can view fields once you manage a system"><NoValue ariaLabel="Hidden" /></span>
          ) : (
            Object.keys(environment.metadata ?? {}).length
          ),
      },
    ],
    actions: (environment) =>
      environmentActions({
        environment,
        canManage: canManageEnvironment(environment.id),
        canCreate,
        isLocked: getLock({ kind: "Environment", entityId: environment.id })
          .isLocked,
        onViewEnvironment: setViewingEnvironment,
        onEditEnvironment: props.onEditEnvironment,
        onCloneEnvironment: props.onCloneEnvironment,
        onDeleteEnvironment: props.onDeleteEnvironment,
      }),
  };

  if (totalCount === 0) {
    return (
      <CreateActionOwnerContext.Provider value={createScope.value}>
        <EmptyState
          ownsCreateAction
          icon={<Boxes className="size-10" />}
          title="No environments yet"
          description="An environment is a place your systems run, such as production, staging or a region. Add one, then attach systems to it."
          actions={
            canCreate ? (
              <Button onClick={onAddEnvironment}>
                <Plus className="mr-2 h-4 w-4" />
                New environment
              </Button>
            ) : undefined
          }
        />
      </CreateActionOwnerContext.Provider>
    );
  }

  return (
    <CreateActionOwnerContext.Provider value={createScope.value}>
      <p className="mb-4 text-sm text-muted-foreground">
        Everyone can see environments and attach their systems to them. Only the
        owning team or an administrator can edit or delete one.
      </p>
      <EnvironmentFieldsDialog
        environment={viewingEnvironment}
        onClose={() => setViewingEnvironment(undefined)}
      />

      {selectedVisible.length > 0 && (
        <div className="mb-3 flex items-center gap-3 rounded-md border border-border bg-muted/40 px-3 py-2">
          <span className="text-sm font-medium">
            {selectedVisible.length} selected
          </span>
          <AssignMenu
            triggerLabel="Attach a system to the selected environments"
            trigger={<span>Add system</span>}
            items={manageableSystems.map((s) => ({ id: s.id, label: s.name }))}
            emptyLabel="No systems you can manage"
            onSelect={(systemId) => {
              props.onAttachSystemToEnvironments(systemId, selectedVisible);
              clearSelection();
            }}
          />
          <BulkScopeToTeamAction
            resourceType={catalogResourceTypes.environment}
            resources={selectedVisible.map((id) => ({
              id,
              name: environments.find((e) => e.id === id)?.name ?? "Unknown environment",
            }))}
            onDone={clearSelection}
          />
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              props.onBulkDeleteEnvironments(selectedVisible);
              clearSelection();
            }}
          >
            <ActionIcon kind="delete" className="mr-1.5 h-4 w-4" />
            Delete
          </Button>
        </div>
      )}

      <DataTable
        noun={{ singular: "environment", plural: "environments" }}
        data={environments}
        columns={columns}
        getRowId={(environment) => environment.id}
        searchable={false}
        // The search sits above the tabs. "None yet" is handled above.
        narrowed
        onClearFilters={props.onClearFilters}
        defaultSort={{ columnId: "name", direction: "asc" }}
        selection={{
          selected,
          onSelectedChange: setSelected,
          canSelect: (environment) => canManageEnvironment(environment.id),
        }}
        toolbar={
          canCreate && createScope.visible ? (
            <Button size="sm" onClick={onAddEnvironment}>
              <Plus className="mr-2 h-4 w-4" />
              New environment
            </Button>
          ) : undefined
        }
      />
    </CreateActionOwnerContext.Provider>
  );
}

/** Derive the member systems and the still-attachable systems for an env. */
function deriveEnvironmentMembers({
  environment,
  systemsById,
  allSystems,
  canManageSystem,
}: {
  environment: Environment;
  systemsById: Map<string, System>;
  allSystems: System[];
  /** Only offer systems the caller can manage (the backend gates by system). */
  canManageSystem: (systemId: string) => boolean;
}): { members: System[]; available: System[]; fieldCount: number } {
  const memberIds = environment.systemIds ?? [];
  const members = memberIds
    .map((id) => systemsById.get(id))
    .filter((s): s is System => s !== undefined);
  const available = allSystems.filter(
    (s) => !memberIds.includes(s.id) && canManageSystem(s.id),
  );
  const fieldCount = Object.keys(environment.metadata ?? {}).length;
  return { members, available, fieldCount };
}

/** An environment's member systems as a compact count-pill + attach menu. */
function EnvironmentMembers({
  environment,
  members,
  available,
  canRemoveSystem,
  onAddSystemToEnvironment,
  onRemoveSystemFromEnvironment,
}: {
  environment: Environment;
  members: System[];
  available: System[];
  /** Detaching a member needs MANAGE on THAT system (backend-enforced). */
  canRemoveSystem: (systemId: string) => boolean;
  onAddSystemToEnvironment: (systemId: string, environmentId: string) => void;
  onRemoveSystemFromEnvironment: (
    systemId: string,
    environmentId: string,
  ) => void;
}): React.ReactElement {
  return (
    <MembershipChips
      noun={{ one: "system", many: "systems" }}
      assigned={members.map((s) => ({ id: s.id, label: s.name }))}
      available={available.map((s) => ({ id: s.id, label: s.name }))}
      canAdd
      canRemove={(item) => canRemoveSystem(item.id)}
      onAdd={(systemId) => onAddSystemToEnvironment(systemId, environment.id)}
      onRemove={(systemId) =>
        onRemoveSystemFromEnvironment(systemId, environment.id)
      }
      removeLabel={(item) => `Remove ${item.label} from ${environment.name}`}
      addLabel={`Attach a system to ${environment.name}`}
      emptyAddLabel="All systems attached"
    />
  );
}

/** What can be done with an environment: team scope, view fields, edit, duplicate, delete. */
function environmentActions({
  environment,
  canManage,
  canCreate,
  isLocked,
  onViewEnvironment,
  onEditEnvironment,
  onCloneEnvironment,
  onDeleteEnvironment,
}: {
  environment: Environment;
  /** Manage grant on THIS environment gates edit/delete (backend-enforced). */
  canManage: boolean;
  /**
   * Whether the caller may CREATE environments. Duplicating writes a new one, so
   * it is gated on create - not on manage of the source. Resolved once at tab
   * level and passed down: the verdict is row-independent.
   */
  canCreate: boolean;
  isLocked: boolean;
  /** Open the read-only key/value view (callers who cannot edit). */
  onViewEnvironment: (environment: Environment) => void;
  onEditEnvironment: (environment: Environment) => void;
  onCloneEnvironment: (environment: Environment) => void;
  onDeleteEnvironment: (id: string) => void;
}): RowActionSet {
  const fieldsAccess = resolveEnvironmentFieldsAccess({
    canManage,
    isLocked,
    fieldsHidden: environment.fieldsHidden === true,
  });
  // A GitOps-managed environment is edited/deleted through its source repo; the
  // backend rejects both here, so disable them rather than 409 on click.
  const lockReason = isLocked ? MANAGED_IN_GIT_TITLE : undefined;
  return manageRowActions({
    controls: (
      <RowActionSlotCell widthClass="min-w-[3.75rem]">
        <ScopeToTeamAction
          resourceType={catalogResourceTypes.environment}
          resourceId={environment.id}
          resourceName={environment.name}
        />
        {fieldsAccess === "view" && (
          <RowAction
            icon={Eye}
            label="View fields"
            name={`of ${environment.name}`}
            onClick={() => onViewEnvironment(environment)}
          />
        )}
      </RowActionSlotCell>
    ),
    edit: canManage
      ? {
          kind: "edit",
          disabledReason: lockReason,
          onClick: () => onEditEnvironment(environment),
        }
      : undefined,
    // A GitOps lock on the source does not block duplicating - the copy is a
    // new, unmanaged environment.
    duplicate: canCreate
      ? { kind: "duplicate", onClick: () => onCloneEnvironment(environment) }
      : undefined,
    remove: canManage
      ? {
          kind: "delete",
          disabledReason: lockReason,
          onClick: () => onDeleteEnvironment(environment.id),
        }
      : undefined,
  });
}
