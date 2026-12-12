import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  useApi,
  accessApiRef,
  mergeReads,
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import { System, Environment, Group, CatalogApi } from "../../api";
import {
  catalogAccess,
  catalogResourceTypes,
  pluginMetadata as catalogPluginMetadata,
} from "@checkstack/catalog-common";
import type { CatalogHealthStatuses } from "@checkstack/catalog-common";
import { APP_DOC_SLUGS, countLabel, docsPath } from "@checkstack/common";
import { TipBanner } from "@checkstack/tips-frontend";
import {
  useConfirm,
  LoadingSpinner,
  AccessDenied,
  QueryErrorState,
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  Button,
} from "@checkstack/ui";
import { ExternalLink } from "lucide-react";

/**
 * In-app deep-link to the Systems and groups concept page (same-origin Starlight
 * build served at `/checkstack/*`). Slug is centralised in `APP_DOC_SLUGS` and
 * guarded against renames by `docs-links.test.ts`.
 */
const DOCS_SYSTEMS_AND_GROUPS = docsPath(APP_DOC_SLUGS.systemsAndGroups);

/** Inline "Learn more" link to the systems-and-groups concept docs. */
const CatalogLearnMore = () => (
  <a
    href={DOCS_SYSTEMS_AND_GROUPS}
    target="_blank"
    rel="noreferrer"
    className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:no-underline"
  >
    Learn more
    <ExternalLink className="h-3 w-3" />
  </a>
);
import { SystemEditor } from "../SystemEditor";
import { newSystemNextStepHref } from "../../catalog-entry-points.logic";
import type { CatalogEditorMode } from "../catalog-clone.logic";
import { GroupEditor } from "../GroupEditor";
import { EnvironmentEditor } from "../EnvironmentEditor";
import { useCatalogBrowseState } from "../../hooks/useCatalogBrowseState";
import { CatalogBrowseToolbar } from "../browse/CatalogBrowseToolbar";
import { CatalogBrowseHealth } from "../browse/CatalogBrowseHealth";
import {
  collectTagOptions,
  filterEnvironments,
  filterManagementLists,
} from "../browse/filterEntities.logic";
import { SystemsTab } from "./SystemsTab";
import { GroupsTab } from "./GroupsTab";
import { EnvironmentsTab } from "./EnvironmentsTab";
import { catalogContract } from "@checkstack/catalog-common";

/** Which management list to show: a mode of the Systems / Groups / Environments pages. */
export type CatalogManagementSection = "systems" | "groups" | "environments";

/**
 * Systems, groups and environments management (formerly the separate
 * `/systems/config` page). The Systems page renders the `systems` section in
 * its Configure mode; the Groups and Environments pages render theirs
 * inline. Every row action is gated per instance inside the lists.
 */
export const CatalogManagement = ({
  section,
}: {
  section: CatalogManagementSection;
}) => {
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const [searchParams, setSearchParams] = useSearchParams();
  // Create capability: gates the "Add System" action and the ?action=create
  // deep-link. A team-scoped user needs a `creator` grant to create systems.
  const { allowed: canManage, loading: accessLoading } =
    accessApi.useProcedureAccess(CatalogApi.contract.createSystem);
  // Surface access: gates reaching this management page at all. A user who can
  // MANAGE an existing system (via a team) should be able to open it to edit
  // that system, even without create capability - matching the route guard.
  const { allowed: canAccessSurface, loading: surfaceLoading } =
    accessApi.useCanAccessType({
      accessRule: catalogAccess.system.manage,
      objectType: catalogResourceTypes.system,
    });
  // Environment create/manage gating now lives in EnvironmentsTab (create verdict
  // for the Add button, per-instance manage for row actions), matching GroupsTab.

  // Dialog state
  const [isSystemEditorOpen, setIsSystemEditorOpen] = useState(false);
  const [editingSystem, setEditingSystem] = useState<System | undefined>();
  // `editingSystem` alone cannot distinguish an edit from a clone - both carry a
  // source record - so the mode is tracked explicitly and decides which
  // mutation the save handler runs.
  const [systemEditorMode, setSystemEditorMode] =
    useState<CatalogEditorMode>("create");
  const [isGroupEditorOpen, setIsGroupEditorOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<Group | undefined>();
  const [isEnvironmentEditorOpen, setIsEnvironmentEditorOpen] = useState(false);
  const [environmentEditorMode, setEnvironmentEditorMode] =
    useState<CatalogEditorMode>("create");
  const [editingEnvironment, setEditingEnvironment] = useState<
    Environment | undefined
  >();

  const confirm = useConfirm();
  /** Ask for confirmation, then run `onConfirm` (every delete here is "danger"). */
  const confirmDelete = async ({
    title,
    description,
    onConfirm,
  }: {
    title: string;
    description: string;
    onConfirm: () => void;
  }) => {
    const confirmed = await confirm({
      title,
      description,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) onConfirm();
  };

  const systemsRead = catalogClient.listSystems.useGatedQuery({});
  const groupsRead = catalogClient.listGroups.useGatedQuery({});
  const environmentsRead = catalogClient.listEnvironments.useGatedQuery({});
  // Every list below renders from these three reads, so their empty states
  // only show once ALL of them are ready; a failed or denied read renders an
  // error / access state instead (the `readyData` fallbacks below are never
  // reached by an empty state: the merged read gates the render).
  const listsRead = mergeReads<unknown, null>({
    reads: [systemsRead, groupsRead, environmentsRead],
    combine: () => null,
  });

  const systemsData = readyData(systemsRead);
  const groupsData = readyData(groupsRead);
  const environmentsData = readyData(environmentsRead);
  const systems = useMemo(() => systemsData?.systems ?? [], [systemsData]);
  const groups = useMemo(() => groupsData ?? [], [groupsData]);
  const environments = useMemo(
    () => environmentsData ?? [],
    [environmentsData],
  );
  const systemsScope =
    systemsRead.state === "ready" ? systemsRead.scope : "all";
  const loading = listsRead.state === "loading";

  // Shared browse/manage filter state (search + group/health/tag), reusing the
  // URL-state hook + pure filter logic so the management lists get the same
  // search/filter/grouping as the browse view.
  const browse = useCatalogBrowseState();
  const tagOptions = useMemo(() => collectTagOptions(systems), [systems]);

  // Bulk health reported by the optional CatalogBrowseHealthSlot filler (shared
  // with the browse view). `null` until/unless a filler reports; powers the
  // health filter and enables the toolbar's health control.
  const [healthStatuses, setHealthStatuses] =
    useState<CatalogHealthStatuses | null>(null);
  const healthEnabled = healthStatuses !== null;
  // Whether the shared health filler is still bulk-fetching, so the manage
  // tabs can show a per-row placeholder instead of health badges popping in.
  const [healthLoading, setHealthLoading] = useState(false);
  const systemIds = useMemo(() => systems.map((s) => s.id), [systems]);

  const filtered = useMemo(
    () =>
      filterManagementLists({
        systems,
        groups,
        // `applied` carries the debounced query, so typing stays smooth.
        state: { ...browse.applied, ...browse.view },
        statuses: healthStatuses ?? undefined,
      }),
    [systems, groups, browse.applied, browse.view, healthStatuses],
  );
  const visibleSystems = filtered.systems;
  const visibleGroups = filtered.groups;

  // Environments have no group/health/tag dimension, so they take only the
  // shared search - through the same matcher the systems list uses.
  const visibleEnvironments = useMemo(
    () => filterEnvironments({ environments, filters: browse.applied }),
    [environments, browse.applied],
  );

  // systemId -> the group ids it belongs to (built from the full group set so a
  // filtered-out group still shows membership).
  const systemGroupMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const group of groups) {
      for (const sysId of group.systemIds ?? []) {
        const existing = map.get(sysId) ?? [];
        existing.push(group.id);
        map.set(sysId, existing);
      }
    }
    return map;
  }, [groups]);

  // systemId -> the environment ids it's attached to (environments carry
  // `systemIds`, mirroring groups).
  const systemEnvMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const env of environments) {
      for (const sysId of env.systemIds ?? []) {
        const existing = map.get(sysId) ?? [];
        existing.push(env.id);
        map.set(sysId, existing);
      }
    }
    return map;
  }, [environments]);

  // Handle ?action=create URL parameter (from command palette)
  useEffect(() => {
    if (searchParams.get("action") === "create" && canManage) {
      setIsSystemEditorOpen(true);
      // Clear the URL param after opening
      searchParams.delete("action");
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, canManage, setSearchParams]);

  // Mutations
  // The system created last, for the "add a health check" next step.
  const [justCreated, setJustCreated] = useState<
    { id: string; name: string } | undefined
  >();
  const createSystemMutation = catalogClient.createSystem.useMutation({
    onSuccess: (created) => {
      setIsSystemEditorOpen(false);
      setJustCreated({ id: created.id, name: created.name });
    },
    // Error is handled in SystemEditor's catch block (inline for team-create
    // errors, generic toast for everything else). No onError here to avoid
    // double-reporting when mutateAsync throws.
  });

  const updateSystemMutation = catalogClient.updateSystem.useMutation({
    // A failed update is shown inline in the SystemEditor (mutateAsync below).
    toast: { ok: "System updated successfully" },
    onSuccess: () => {
      setIsSystemEditorOpen(false);
      setEditingSystem(undefined);
    },
  });

  const deleteSystemMutation = catalogClient.deleteSystem.useMutation({
    toast: { ok: "System deleted successfully", fail: "Failed to delete system" },
  });

  const createGroupMutation = catalogClient.createGroup.useMutation({
    toast: { ok: "Group created successfully" },
    onSuccess: () => {
      setIsGroupEditorOpen(false);
      setEditingGroup(undefined);
    },
    // Error handled in GroupEditor's catch (inline for team-create errors,
    // generic toast otherwise). No onError here to avoid double-reporting when
    // mutateAsync throws.
  });

  const deleteGroupMutation = catalogClient.deleteGroup.useMutation({
    toast: { ok: "Group deleted successfully", fail: "Failed to delete group" },
  });

  const reorderGroupsMutation = catalogClient.reorderGroups.useMutation({
    toast: { fail: "Failed to reorder groups" },
  });

  const updateGroupMutation = catalogClient.updateGroup.useMutation({
    // A failed update is shown inline in the GroupEditor (mutateAsync below).
    toast: { ok: "Group updated successfully" },
    onSuccess: () => {
      setIsGroupEditorOpen(false);
      setEditingGroup(undefined);
    },
  });

  const addSystemToGroupMutation = catalogClient.addSystemToGroup.useMutation({
    toast: { ok: "System added to group successfully", fail: "Failed to add system to group" },
  });

  const removeSystemFromGroupMutation =
    catalogClient.removeSystemFromGroup.useMutation({
      toast: { ok: "System removed from group successfully", fail: "Failed to remove system from group" },
    });

  const createEnvironmentMutation = catalogClient.createEnvironment.useMutation({
    toast: { ok: "Environment created successfully" },
    onSuccess: () => {
      setIsEnvironmentEditorOpen(false);
      setEditingEnvironment(undefined);
    },
    // Error handled in EnvironmentEditor's catch (inline for team-create errors,
    // generic toast otherwise). No onError here to avoid double-reporting when
    // mutateAsync throws.
  });

  const updateEnvironmentMutation = catalogClient.updateEnvironment.useMutation({
    // A failed update is shown inline in the EnvironmentEditor (mutateAsync below).
    toast: { ok: "Environment updated successfully" },
    onSuccess: () => {
      setIsEnvironmentEditorOpen(false);
      setEditingEnvironment(undefined);
    },
  });

  const deleteEnvironmentMutation = catalogClient.deleteEnvironment.useMutation({
    toast: { ok: "Environment deleted successfully", fail: "Failed to delete environment" },
  });

  // System<->environment membership is a full-set replace; the add/remove
  // helpers below recompute the set from `systemEnvMap`.
  const setSystemEnvironmentsMutation =
    catalogClient.setSystemEnvironments.useMutation({
      toast: { fail: "Failed to update system environments" },
    });

  // Handlers
  const handleSaveSystem = async (data: {
    name: string;
    description?: string;
    teamId?: string;
    metadata?: Record<string, string>;
  }) => {
    // A clone has an `editingSystem` (its source) but must CREATE.
    // mutateAsync so a failure propagates to SystemEditor's catch block, which
    // shows it inline (team-create errors at the TeamOwnershipPicker).
    await (systemEditorMode === "edit" && editingSystem
      ? updateSystemMutation.mutateAsync({
          id: editingSystem.id,
          data: {
            name: data.name,
            description: data.description,
            metadata: data.metadata,
          },
        })
      : createSystemMutation.mutateAsync(data));
  };

  const handleSaveGroup = async (data: { name: string; teamId?: string }) => {
    if (editingGroup) {
      // Edit never carries teamId (create-only); strip it defensively.
      const { teamId: _teamId, ...updateData } = data;
      await updateGroupMutation.mutateAsync({ id: editingGroup.id, data: updateData });
    } else {
      // mutateAsync so team-create errors propagate to GroupEditor's catch
      // (inline OWNER_TEAM_REQUIRED routing to the TeamOwnershipPicker).
      await createGroupMutation.mutateAsync(data);
    }
  };

  const handleDeleteSystem = (id: string) => {
    const system = systems.find((s) => s.id === id);
    void confirmDelete({
      title: "Delete system",
      description: `Are you sure you want to delete "${system?.name}"? This will remove the system from all groups as well.`,
      onConfirm: () => deleteSystemMutation.mutate({ id }),
    });
  };

  const handleBulkDeleteSystems = (ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length === 1) {
      handleDeleteSystem(ids[0]);
      return;
    }
    void confirmDelete({
      title: `Delete ${countLabel({ count: ids.length, singular: "system" })}`,
      description:
        ids.length === 1
          ? "Are you sure you want to delete this system? This will remove it from all groups as well."
          : `Are you sure you want to delete these ${countLabel({ count: ids.length, singular: "system" })}? This will remove them from all groups as well.`,
      onConfirm: () => {
        for (const id of ids) deleteSystemMutation.mutate({ id });
      },
    });
  };

  const handleDeleteGroup = (id: string) => {
    const group = groups.find((g) => g.id === id);
    void confirmDelete({
      title: "Delete group",
      description: `Are you sure you want to delete "${group?.name}"? This action cannot be undone.`,
      onConfirm: () => deleteGroupMutation.mutate({ id }),
    });
  };

  const handleBulkDeleteGroups = (ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length === 1) {
      handleDeleteGroup(ids[0]);
      return;
    }
    void confirmDelete({
      title: `Delete ${countLabel({ count: ids.length, singular: "group" })}`,
      description:
        ids.length === 1
          ? "Are you sure you want to delete this group? This action cannot be undone."
          : `Are you sure you want to delete these ${countLabel({ count: ids.length, singular: "group" })}? This action cannot be undone.`,
      onConfirm: () => {
        for (const id of ids) deleteGroupMutation.mutate({ id });
      },
    });
  };

  const handleAddSystemToGroup = (systemId: string, groupId: string) => {
    addSystemToGroupMutation.mutate({ groupId, systemId });
  };

  const handleRemoveSystemFromGroup = (groupId: string, systemId: string) => {
    removeSystemFromGroupMutation.mutate({ groupId, systemId });
  };

  const handleSaveEnvironment = async (data: {
    name: string;
    description?: string;
    teamId?: string;
    metadata?: Record<string, string>;
  }) => {
    // A clone has an `editingEnvironment` (its source) but must CREATE.
    if (environmentEditorMode === "edit" && editingEnvironment) {
      // Edit never carries teamId (create-only); strip it defensively.
      const { teamId: _teamId, ...updateData } = data;
      await updateEnvironmentMutation.mutateAsync({
        environmentId: editingEnvironment.id,
        data: updateData,
      });
    } else {
      // mutateAsync so team-create errors propagate to EnvironmentEditor's catch.
      await createEnvironmentMutation.mutateAsync(data);
    }
  };

  const handleDeleteEnvironment = (id: string) => {
    const environment = environments.find((e) => e.id === id);
    void confirmDelete({
      title: "Delete environment",
      description: `Are you sure you want to delete "${environment?.name}"? This will remove it from all systems.`,
      onConfirm: () => deleteEnvironmentMutation.mutate({ environmentId: id }),
    });
  };

  const handleBulkDeleteEnvironments = (ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length === 1) {
      handleDeleteEnvironment(ids[0]);
      return;
    }
    void confirmDelete({
      title: `Delete ${countLabel({ count: ids.length, singular: "environment" })}`,
      description:
        ids.length === 1
          ? "Are you sure you want to delete this environment? This will remove it from all systems."
          : `Are you sure you want to delete these ${countLabel({ count: ids.length, singular: "environment" })}? This will remove them from all systems.`,
      onConfirm: () => {
        for (const id of ids) deleteEnvironmentMutation.mutate({ environmentId: id });
      },
    });
  };

  // Attach ONE system to many environments in a single desired-set write. Env
  // membership is stored as the system's env set (setSystemEnvironments is a
  // read-modify-write), so looping per env would race on the shared systemId and
  // only the last add would stick; union up-front and write once instead.
  const handleAttachSystemToEnvironments = (
    systemId: string,
    environmentIds: string[],
  ) => {
    const current = systemEnvMap.get(systemId) ?? [];
    const next = [...new Set([...current, ...environmentIds])];
    if (next.length === current.length) return;
    setSystemEnvironmentsMutation.mutate({ systemId, environmentIds: next });
  };

  const handleAddSystemEnvironment = (
    systemId: string,
    environmentId: string,
  ) => {
    const current = systemEnvMap.get(systemId) ?? [];
    if (current.includes(environmentId)) return;
    setSystemEnvironmentsMutation.mutate({
      systemId,
      environmentIds: [...current, environmentId],
    });
  };

  const handleRemoveSystemEnvironment = (
    systemId: string,
    environmentId: string,
  ) => {
    const current = systemEnvMap.get(systemId) ?? [];
    setSystemEnvironmentsMutation.mutate({
      systemId,
      environmentIds: current.filter((id) => id !== environmentId),
    });
  };

  const hasContent = systems.length > 0 || groups.length > 0;

  if (loading || accessLoading || surfaceLoading) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }
  // Configure mode needs the manage rule or a team grant on some system
  // (matches the old management route's `manageCapability`). Groups and
  // Environments stay readable; their rows gate each action.
  if (section === "systems" && !canAccessSurface) return <AccessDenied />;
  if (listsRead.state === "denied" || listsRead.state === "idle") {
    return <AccessDenied />;
  }
  if (listsRead.state === "error") {
    return (
      <QueryErrorState
        error={listsRead.error}
        resource="the catalog"
        onRetry={() => void listsRead.refetch()}
      />
    );
  }

  return (
    <>
      {/* With no systems the empty state already explains the catalog: one
          explanation, not a banner on top of it (UX critic M5). */}
      {/* The success note after "Add system" replaces the banner: one
          message above the list, not two stacked (UX re-check M5). */}
      {section === "systems" && systems.length > 0 && !justCreated && (
      <TipBanner
        plugin={catalogPluginMetadata}
        id="config.intro"
        // The text points at adding systems: people who cannot create one see
        // the same explanation without the "start here" push.
        gate={{ procedure: catalogContract.createSystem }}
        readOnly={{
          title: "The catalog is your inventory",
          description: (
            <>
              A system is a thing you monitor; groups bundle systems by team or
              domain, and environments tag where they run. Health checks, SLOs
              and incidents attach to these systems. <CatalogLearnMore />
            </>
          ),
        }}
        title="Start here: the catalog is your inventory"
        description={
          <>
            A system is a thing you monitor; groups bundle systems by team or
            domain, and environments tag where they run. Everything else - health
            checks, SLOs, incidents - attaches to the systems you add here, so
            this is the usual first step. <CatalogLearnMore />
          </>
        }
      />
      )}

      {/* Follow-through after "Create system" (UX critic M5): the next step
          is a health check for that system. Its Checks tab offers one. */}
      {section === "systems" && justCreated && (
        <Alert variant="success" className="mb-4">
          <AlertContent>
            <AlertTitle>{justCreated.name} created</AlertTitle>
            <AlertDescription>
              Next, add a health check so its status reflects reality.{" "}
              <Link
                to={newSystemNextStepHref({ systemId: justCreated.id })}
                className="font-medium text-link underline-offset-2 hover:underline"
              >
                Add a health check
              </Link>
            </AlertDescription>
          </AlertContent>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setJustCreated(undefined)}
          >
            Dismiss
          </Button>
        </Alert>
      )}

      {hasContent && (
        <div className="mb-4">
          {/* Headless health boundary (slot unfilled → renders nothing). */}
          <CatalogBrowseHealth
            systemIds={systemIds}
            onStatuses={setHealthStatuses}
            onLoading={setHealthLoading}
          />
          {/* One toolbar: the filter state lives in the URL, so moving between
              Systems, Groups and Environments keeps the same search. */}
          <CatalogBrowseToolbar
            filters={browse.filters.state}
            onFiltersChange={browse.filters.setState}
            onClear={browse.filters.clear}
            groups={groups}
            tagOptions={tagOptions}
            healthEnabled={healthEnabled}
          />
        </div>
      )}

      {section === "systems" && (
        <SystemsTab
          systems={visibleSystems}
          totalCount={systems.length}
          scope={systemsScope}
          healthLoading={healthLoading}
          allGroups={groups}
          systemGroupMap={systemGroupMap}
          allEnvironments={environments}
          systemEnvMap={systemEnvMap}
          onAddToEnvironment={handleAddSystemEnvironment}
          onRemoveFromEnvironment={handleRemoveSystemEnvironment}
          onEditSystem={(s) => {
            setEditingSystem(s);
            setSystemEditorMode("edit");
            setIsSystemEditorOpen(true);
          }}
          onCloneSystem={(s) => {
            setEditingSystem(s);
            setSystemEditorMode("clone");
            setIsSystemEditorOpen(true);
          }}
          onDeleteSystem={handleDeleteSystem}
          onBulkDeleteSystems={handleBulkDeleteSystems}
          onAddToGroup={handleAddSystemToGroup}
          onRemoveFromGroup={handleRemoveSystemFromGroup}
          onClearFilters={browse.filters.clear}
        />
      )}

      {section === "groups" && (
        <GroupsTab
          groups={visibleGroups}
          orderedGroups={groups}
          isFiltered={browse.filters.active}
          totalCount={groups.length}
          allSystems={systems}
          onAddGroup={() => {
            setEditingGroup(undefined);
            setIsGroupEditorOpen(true);
          }}
          onEditGroup={(group) => {
            setEditingGroup(group);
            setIsGroupEditorOpen(true);
          }}
          onDeleteGroup={handleDeleteGroup}
          onBulkDeleteGroups={handleBulkDeleteGroups}
          onReorderGroups={(orderedIds) =>
            reorderGroupsMutation.mutate({ orderedIds })
          }
          onAddToGroup={handleAddSystemToGroup}
          onRemoveFromGroup={handleRemoveSystemFromGroup}
          onClearFilters={browse.filters.clear}
        />
      )}

      {section === "environments" && (
        <EnvironmentsTab
          environments={visibleEnvironments}
          totalCount={environments.length}
          allSystems={systems}
          onAddSystemToEnvironment={handleAddSystemEnvironment}
          onRemoveSystemFromEnvironment={handleRemoveSystemEnvironment}
          onAttachSystemToEnvironments={handleAttachSystemToEnvironments}
          onAddEnvironment={() => {
            setEditingEnvironment(undefined);
            setEnvironmentEditorMode("create");
            setIsEnvironmentEditorOpen(true);
          }}
          onEditEnvironment={(env) => {
            setEditingEnvironment(env);
            setEnvironmentEditorMode("edit");
            setIsEnvironmentEditorOpen(true);
          }}
          onCloneEnvironment={(env) => {
            setEditingEnvironment(env);
            setEnvironmentEditorMode("clone");
            setIsEnvironmentEditorOpen(true);
          }}
          onDeleteEnvironment={handleDeleteEnvironment}
          onBulkDeleteEnvironments={handleBulkDeleteEnvironments}
          onClearFilters={browse.filters.clear}
        />
      )}

      {/* Dialogs */}
      <SystemEditor
        open={isSystemEditorOpen}
        onClose={() => {
          setIsSystemEditorOpen(false);
          setEditingSystem(undefined);
          // Reset the mode too. Every open path sets it today, so a stale
          // "clone" is currently unreachable - but leaving it set means a
          // future open path that forgets would silently render a Clone dialog
          // with no source record.
          setSystemEditorMode("create");
        }}
        onSave={handleSaveSystem}
        mode={systemEditorMode}
        initialData={
          editingSystem
            ? {
                id: editingSystem.id,
                name: editingSystem.name,
                description: editingSystem.description ?? undefined,
                metadata: editingSystem.metadata,
              }
            : undefined
        }
      />

      <GroupEditor
        open={isGroupEditorOpen}
        onClose={() => {
          setIsGroupEditorOpen(false);
          setEditingGroup(undefined);
        }}
        onSave={handleSaveGroup}
        initialData={
          editingGroup
            ? { id: editingGroup.id, name: editingGroup.name }
            : undefined
        }
      />

      <EnvironmentEditor
        open={isEnvironmentEditorOpen}
        onClose={() => {
          setIsEnvironmentEditorOpen(false);
          setEditingEnvironment(undefined);
          setEnvironmentEditorMode("create");
        }}
        onSave={handleSaveEnvironment}
        mode={environmentEditorMode}
        initialData={
          editingEnvironment
            ? {
                id: editingEnvironment.id,
                name: editingEnvironment.name,
                description: editingEnvironment.description ?? undefined,
                metadata: editingEnvironment.metadata,
              }
            : undefined
        }
      />
    </>
  );
};
