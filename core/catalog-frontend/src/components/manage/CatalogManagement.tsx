import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  useApi,
  accessApiRef,
  mergeReads,
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import { Group, CatalogApi } from "../../api";
import {
  CATALOG_CREATED_PARAM,
  catalogAccess,
  catalogCreateEnvironmentHref,
  catalogCreateSystemHref,
  catalogEditEnvironmentHref,
  catalogEditSystemHref,
  catalogResourceTypes,
  pluginMetadata as catalogPluginMetadata,
} from "@checkstack/catalog-common";
import type { CatalogHealthStatuses } from "@checkstack/catalog-common";
import { APP_DOC_SLUGS, countLabel, runBulkAction, docsPath, doneText, CHANGES_SAVED } from "@checkstack/common";
import { TipBanner } from "@checkstack/tips-frontend";
import {
  useConfirm,
  useToast,
  type ConfirmDeleteOptions,
  LoadingSpinner,
  AccessDenied,
  QueryErrorState,
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  Button,
  linkClass,
  cn,
} from "@checkstack/ui";
import { ExternalLink } from "lucide-react";

/**
 * In-app deep-link to the Systems and groups concept page (same-origin Starlight
 * build served at `/checkstack/*`). Slug is centralized in `APP_DOC_SLUGS` and
 * guarded against renames by `docs-links.test.ts`.
 */
const DOCS_SYSTEMS_AND_GROUPS = docsPath({ slug: APP_DOC_SLUGS.systemsAndGroups });

/** Inline "Learn more" link to the systems-and-groups concept docs. */
const CatalogLearnMore = () => (
  // sentence-link: ends the page description
  <a
    href={DOCS_SYSTEMS_AND_GROUPS}
    target="_blank"
    rel="noreferrer"
    className={cn("inline-flex items-center gap-0.5", linkClass)}
  >
    Learn more
    <ExternalLink className="h-3 w-3" />
  </a>
);
import { newSystemNextStepHref } from "@checkstack/catalog-common";
import { GroupEditor } from "../GroupEditor";
import { useCatalogBrowseState } from "../../hooks/useCatalogBrowseState";
import {
  bulkAddMessage,
  bulkDeleteMessage,
  groupDeleteLoses,
} from "./deleteCopy.logic";
import { CatalogBrowseToolbar } from "../browse/CatalogBrowseToolbar";
import {
  collectTagOptions,
  filterEnvironments,
  filterManagementLists,
} from "../browse/filterEntities.logic";
import type { SystemsTabProps } from "./SystemsTab";
import { GroupsTab } from "./GroupsTab";
import { EnvironmentsTab } from "./EnvironmentsTab";
import { catalogContract } from "@checkstack/catalog-common";

/** Which management list to show: a mode of the Systems / Groups / Environments pages. */
export type CatalogManagementSection = "systems" | "groups" | "environments";

/**
 * Systems, groups and environments management (formerly the separate
 * `/systems/config` page). The Systems page renders the `systems` section in
 * its edit mode; the Groups and Environments pages render theirs
 * inline. Every row action is gated per instance inside the lists.
 */
export const CatalogManagement = ({
  section,
  healthStatuses,
  renderSystems,
}: {
  section: CatalogManagementSection;
  /** Check health per system, for the health filter of the `systems` section. */
  healthStatuses?: CatalogHealthStatuses;
  /**
   * Draws the `systems` section. The Systems page brings it, because the list
   * follows the environment of the top bar, which Groups and Environments do not.
   */
  renderSystems?: (
    props: Omit<SystemsTabProps, "healthLoading" | "resolvedStatuses">,
  ) => React.ReactNode;
}) => {
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  // Create capability (loading only): the "New system" page itself is gated by
  // its route. A team-scoped user needs a `creator` grant to create systems.
  const { loading: accessLoading } = accessApi.useProcedureAccess(
    CatalogApi.contract.createSystem,
  );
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

  // Systems and environments have full-page editors (their own routes); the
  // small name-only group editor stays a dialog.
  const [isGroupEditorOpen, setIsGroupEditorOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<Group | undefined>();

  const confirm = useConfirm();
  const toast = useToast();
  /** Ask for confirmation, then run `onConfirm`. */
  const confirmThenDelete = async ({
    onConfirm,
    ...facts
  }: Pick<ConfirmDeleteOptions, "type" | "name" | "loses"> & {
    onConfirm: () => void;
  }) => {
    if (await confirm.confirmDelete(facts)) onConfirm();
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

  const filtered = useMemo(
    () =>
      filterManagementLists({
        systems,
        groups,
        // `applied` carries the debounced query, so typing stays smooth.
        state: { ...browse.applied, ...browse.view },
        statuses: healthStatuses,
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

  // `?action=create` (old bookmarks and links) opens the "New system" page.
  useEffect(() => {
    if (searchParams.get("action") === "create") {
      void navigate(catalogCreateSystemHref(), { replace: true });
    }
  }, [searchParams, navigate]);

  // The system the "New system" page just created (`?created=<id>`), for the
  // "add a health check" next step. Named from the list once it has it.
  const createdId = searchParams.get(CATALOG_CREATED_PARAM);
  const justCreated = createdId
    ? {
        id: createdId,
        name: systems.find((s) => s.id === createdId)?.name ?? "System",
      }
    : undefined;
  const dismissJustCreated = () =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(CATALOG_CREATED_PARAM);
        return next;
      },
      { replace: true },
    );

  // Mutations
  /** One message for a whole bulk delete; amber when something was kept. */
  const showBulkDeleted = ({ text, complete }: { text: string; complete: boolean }) =>
    complete ? toast.success(text) : toast.warning(text);

  /** Delete any number of items and say once how it went. */
  const deleteInBulk = ({
    ids,
    singular,
    run,
  }: {
    ids: string[];
    singular: Parameters<typeof bulkDeleteMessage>[0]["singular"];
    run: (
      batch: string[],
    ) => Promise<{ results: Parameters<typeof bulkDeleteMessage>[0]["results"] }>;
  }) =>
    void runBulkAction({ ids, run })
      .then(({ results }) =>
        showBulkDeleted(bulkDeleteMessage({ results: [...results], singular })),
      )
      // The mutation reports the failure.
      .catch(() => {});

  /** Run several writes and say once how it went, not once per write. */
  const addMany = async ({
    writes,
    ok,
  }: {
    writes: Promise<unknown>[];
    ok: string;
  }) => {
    if (writes.length === 0) return;
    const settled = await Promise.allSettled(writes);
    const failed = settled.filter((write) => write.status === "rejected").length;
    const text = bulkAddMessage({ total: writes.length, failed, ok });
    if (failed === 0) toast.success(text);
    else toast.error(text);
  };

  const deleteSystemMutation = catalogClient.deleteSystem.useMutation({
    toast: { ok: doneText({ thing: "System", done: "deleted" }), fail: "Could not delete the system" },
  });

  const bulkDeleteSystemsMutation = catalogClient.bulkDeleteSystems.useMutation({
    toast: { fail: "Could not delete the systems" },
  });

  const createGroupMutation = catalogClient.createGroup.useMutation({
    toast: { ok: doneText({ thing: "Group", done: "created" }) },
    onSuccess: () => {
      setIsGroupEditorOpen(false);
      setEditingGroup(undefined);
    },
    // Error handled in GroupEditor's catch (inline for team-create errors,
    // generic toast otherwise). No onError here to avoid double-reporting when
    // mutateAsync throws.
  });

  const deleteGroupMutation = catalogClient.deleteGroup.useMutation({
    toast: { ok: doneText({ thing: "Group", done: "deleted" }), fail: "Could not delete the group" },
  });

  const bulkDeleteGroupsMutation = catalogClient.bulkDeleteGroups.useMutation({
    toast: { fail: "Could not delete the groups" },
  });

  const reorderGroupsMutation = catalogClient.reorderGroups.useMutation({
    toast: { fail: "Could not reorder the groups" },
  });

  const updateGroupMutation = catalogClient.updateGroup.useMutation({
    // A failed update is shown inline in the GroupEditor (mutateAsync below).
    toast: { ok: CHANGES_SAVED },
    onSuccess: () => {
      setIsGroupEditorOpen(false);
      setEditingGroup(undefined);
    },
  });

  const addSystemToGroupMutation = catalogClient.addSystemToGroup.useMutation({
    toast: { ok: "System added to the group.", fail: "Could not add the system to the group" },
  });

  // Adding many at once reports once, through `addMany`.
  const addManyToGroupsMutation = catalogClient.addSystemToGroup.useMutation();
  const addManyToEnvironmentMutation =
    catalogClient.setSystemEnvironments.useMutation();

  const removeSystemFromGroupMutation =
    catalogClient.removeSystemFromGroup.useMutation({
      toast: { ok: "System removed from the group.", fail: "Could not remove the system from the group" },
    });

  const deleteEnvironmentMutation = catalogClient.deleteEnvironment.useMutation({
    toast: { ok: doneText({ thing: "Environment", done: "deleted" }), fail: "Could not delete the environment" },
  });

  const bulkDeleteEnvironmentsMutation = catalogClient.bulkDeleteEnvironments.useMutation({
    toast: { fail: "Could not delete the environments" },
  });

  // System<->environment membership is a full-set replace; the add/remove
  // helpers below recompute the set from `systemEnvMap`.
  const setSystemEnvironmentsMutation =
    catalogClient.setSystemEnvironments.useMutation({
      toast: { fail: "Could not update the system environments" },
    });

  // Handlers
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
    void confirmThenDelete({
      type: "system",
      name: system?.name ?? "this system",
      loses: "It is taken out of every group.",
      onConfirm: () => deleteSystemMutation.mutate({ id }),
    });
  };

  const handleBulkDeleteSystems = (ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length === 1) {
      handleDeleteSystem(ids[0]);
      return;
    }
    void confirmThenDelete({
      type: "systems",
      name: countLabel({ count: ids.length, singular: "system" }),
      loses: "They are taken out of every group.",
      onConfirm: () =>
        deleteInBulk({
          ids,
          singular: "system",
          run: (batch) => bulkDeleteSystemsMutation.mutateAsync({ ids: batch }),
        }),
    });
  };

  const handleDeleteGroup = (id: string) => {
    const group = groups.find((g) => g.id === id);
    void confirmThenDelete({
      type: "group",
      name: group?.name ?? "this group",
      loses: groupDeleteLoses({ systemCount: group?.systemIds?.length ?? 0 }),
      onConfirm: () => deleteGroupMutation.mutate({ id }),
    });
  };

  const handleBulkDeleteGroups = (ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length === 1) {
      handleDeleteGroup(ids[0]);
      return;
    }
    void confirmThenDelete({
      type: "groups",
      name: countLabel({ count: ids.length, singular: "group" }),
      loses: "The systems in them stay.",
      onConfirm: () =>
        deleteInBulk({
          ids,
          singular: "group",
          run: (batch) => bulkDeleteGroupsMutation.mutateAsync({ ids: batch }),
        }),
    });
  };

  const handleAddSystemToGroup = (systemId: string, groupId: string) => {
    addSystemToGroupMutation.mutate({ groupId, systemId });
  };

  const handleAddManyToGroups = (
    pairs: { systemId: string; groupId: string }[],
  ) => {
    const oneSystem = new Set(pairs.map((pair) => pair.systemId)).size === 1;
    void addMany({
      writes: pairs.map((pair) => addManyToGroupsMutation.mutateAsync(pair)),
      ok: oneSystem
        ? `Added to ${countLabel({ count: pairs.length, singular: "group" })}.`
        : `${countLabel({ count: pairs.length, singular: "system" })} added to the group.`,
    });
  };

  const handleAddManyToEnvironment = (
    systemIds: string[],
    environmentId: string,
  ) =>
    void addMany({
      writes: systemIds.map((systemId) =>
        addManyToEnvironmentMutation.mutateAsync({
          systemId,
          environmentIds: [...(systemEnvMap.get(systemId) ?? []), environmentId],
        }),
      ),
      ok: `${countLabel({ count: systemIds.length, singular: "system" })} added to the environment.`,
    });

  const handleRemoveSystemFromGroup = (groupId: string, systemId: string) => {
    removeSystemFromGroupMutation.mutate({ groupId, systemId });
  };

  const handleDeleteEnvironment = (id: string) => {
    const environment = environments.find((e) => e.id === id);
    void confirmThenDelete({
      type: "environment",
      name: environment?.name ?? "this environment",
      loses: "It is taken off every system.",
      onConfirm: () => deleteEnvironmentMutation.mutate({ environmentId: id }),
    });
  };

  const handleBulkDeleteEnvironments = (ids: string[]) => {
    if (ids.length === 0) return;
    if (ids.length === 1) {
      handleDeleteEnvironment(ids[0]);
      return;
    }
    void confirmThenDelete({
      type: "environments",
      name: countLabel({ count: ids.length, singular: "environment" }),
      loses: "They are taken off every system.",
      onConfirm: () =>
        deleteInBulk({
          ids,
          singular: "environment",
          run: (batch) => bulkDeleteEnvironmentsMutation.mutateAsync({ ids: batch }),
        }),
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

  const hasContent =
    systems.length > 0 || groups.length > 0 || environments.length > 0;

  if (loading || accessLoading || surfaceLoading) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }
  // The edit mode needs the manage rule or a team grant on some system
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

  const sectionIsEmpty =
    { systems: visibleSystems, groups: visibleGroups, environments: visibleEnvironments }[
      section
    ].length === 0;

  return (
    <>
      {/* With no systems the empty state already explains the catalog: one
          explanation, not a banner on top of it (UX critic M5). */}
      {/* The success note after "Create system" replaces the banner: one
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
        <Alert tone="success" className="mb-4">
          <AlertContent>
            <AlertTitle>{justCreated.name} created</AlertTitle>
            <AlertDescription>
              Next, create a health check so its status reflects reality.{" "}
              <Link
                to={newSystemNextStepHref({ systemId: justCreated.id })}
                className={cn(linkClass, "font-medium")}
              >
                New health check
              </Link>
            </AlertDescription>
          </AlertContent>
          <Button
            variant="ghost"
            size="sm"
            onClick={dismissJustCreated}
          >
            Dismiss
          </Button>
        </Alert>
      )}

      {hasContent && (
        <div className="mb-4">
          {/* One toolbar: the filter state lives in the URL, so moving between
              Systems, Groups and Environments keeps the same search. */}
          <CatalogBrowseToolbar
            filters={browse.filters.state}
            onFiltersChange={browse.filters.setState}
            onClear={sectionIsEmpty ? undefined : browse.filters.clear}
            groups={groups}
            tagOptions={tagOptions}
            healthEnabled={healthStatuses !== undefined}
            subject={section}
            count={{
              systems: { shown: visibleSystems.length, total: systems.length },
              groups: { shown: visibleGroups.length, total: groups.length },
              environments: { shown: visibleEnvironments.length, total: environments.length },
            }[section]}
          />
        </div>
      )}

      {section === "systems" &&
        renderSystems?.({
          systems: visibleSystems,
          totalCount: systems.length,
          scope: systemsScope,
          allGroups: groups,
          systemGroupMap,
          allEnvironments: environments,
          systemEnvMap,
          onAddToEnvironment: handleAddSystemEnvironment,
          onRemoveFromEnvironment: handleRemoveSystemEnvironment,
          onEditSystem: (s) =>
            void navigate(catalogEditSystemHref({ systemId: s.id })),
          onCloneSystem: (s) =>
            void navigate(catalogCreateSystemHref({ cloneFrom: s.id })),
          onDeleteSystem: handleDeleteSystem,
          onBulkDeleteSystems: handleBulkDeleteSystems,
          onAddToGroup: handleAddSystemToGroup,
          onAddManyToGroups: handleAddManyToGroups,
          onAddManyToEnvironment: handleAddManyToEnvironment,
          onRemoveFromGroup: handleRemoveSystemFromGroup,
          onClearFilters: browse.filters.clear,
        })}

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
          onAddManyToGroups={handleAddManyToGroups}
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
          onAddEnvironment={() => void navigate(catalogCreateEnvironmentHref())}
          onEditEnvironment={(env) =>
            void navigate(catalogEditEnvironmentHref({ environmentId: env.id }))
          }
          onCloneEnvironment={(env) =>
            void navigate(catalogCreateEnvironmentHref({ cloneFrom: env.id }))
          }
          onDeleteEnvironment={handleDeleteEnvironment}
          onBulkDeleteEnvironments={handleBulkDeleteEnvironments}
          onClearFilters={browse.filters.clear}
        />
      )}

      {/* The small name-only group editor stays a dialog. */}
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

    </>
  );
};
