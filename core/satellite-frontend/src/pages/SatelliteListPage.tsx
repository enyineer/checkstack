import React, { useMemo, useState } from "react";
import {
  readyData,
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  SatelliteApi,
  satelliteAccess,
  satelliteAlertType,
  satelliteTarget,
  pluginMetadata as satellitePluginMetadata,
} from "@checkstack/satellite-common";
import { followRef } from "@checkstack/notification-common";
import {
  FollowButton,
  FollowStatesProvider,
} from "@checkstack/notification-frontend";
import { Tip } from "@checkstack/tips-frontend";
import type { SatelliteWithStatus } from "@checkstack/satellite-common";
import {
  Button,
  LoadingSpinner,
  EmptyState,
  ListEmptyState,
  DataTable,
  type DataTableColumn,
  RowActions,
  RowAction,
  RowActionMenu,
  useConfirm,
  SettingsPageLayout,
  SettingsSection,
  formatRelativeTime,
  QueryBoundary,
} from "@checkstack/ui";
import { Plus, Satellite, Trash, MapPin, KeyRound, Pencil } from "lucide-react";
import { SatelliteStatusBadge } from "../components/SatelliteStatusBadge";
import { CapabilityBadges } from "../components/CapabilityBadges";
import { StrategyReadinessList } from "../components/StrategyReadinessList";
import { FleetSummaryStrip } from "../components/FleetSummaryStrip";
import { SatelliteMobileCard } from "../components/SatelliteMobileCard";
import { CreateSatelliteDialog } from "../components/CreateSatelliteDialog";
import { EditSatelliteDialog } from "../components/EditSatelliteDialog";
import { RotateSatelliteTokenDialog } from "../components/RotateSatelliteTokenDialog";
import {
  useProvenanceLocks,
  GitOpsSourceBadge,
} from "@checkstack/gitops-frontend";

const SatelliteListPageContent: React.FC = () => {
  const satelliteClient = usePluginClient(SatelliteApi);
  const accessApi = useApi(accessApiRef);

  // The page is a READ surface (list + status); create / edit / reset token /
  // delete are manage actions. The read verdict gates the page, the manage
  // verdict (derived from the create procedure) gates the controls.
  const { allowed: canRead, loading: accessLoading } = accessApi.useAccess(
    satelliteAccess.satellite.read,
  );
  const { allowed: canManage } = accessApi.useProcedureAccess(
    SatelliteApi.contract.createSatellite,
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<
    SatelliteWithStatus | undefined
  >();
  const confirm = useConfirm();
  const [rotateTarget, setRotateTarget] = useState<
    SatelliteWithStatus | undefined
  >();

  const { getLock } = useProvenanceLocks();

  const satellitesQuery = satelliteClient.listSatellites.useGatedQuery();
  const { refetch } = satellitesQuery;
  // Rows only for a ready read: the empty, error and denied states are the
  // QueryBoundary's below.
  const satellites = readyData(satellitesQuery);

  const deleteMutation = satelliteClient.deleteSatellite.useMutation({
    toast: { ok: "Satellite deleted", fail: "Failed to delete satellite" },
    onSuccess: () => {
      void refetch();
    },
  });

  const handleDelete = async (satellite: SatelliteWithStatus) => {
    const confirmed = await confirm({
      title: "Delete satellite",
      description: `Are you sure you want to delete satellite "${satellite.name}"? This will remove all satellite assignments from health checks.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id: satellite.id });
  };

  const satelliteList = useMemo(() => satellites?.satellites ?? [], [satellites]);
  // Every row's Follow button reads its state from ONE request.
  const followItems = useMemo(
    () => satelliteList.map((sat) => followRef(satelliteTarget, sat.id)),
    [satelliteList],
  );

  const baseColumns: DataTableColumn<SatelliteWithStatus>[] = [
    {
      id: "name",
      header: "Name",
      sortValue: (sat) => sat.name,
      searchValue: (sat) => sat.name,
      cell: (sat) => {
        const lock = getLock({ kind: "Satellite", entityId: sat.id });
        return (
          <div className="flex items-center gap-3">
            {lock.isLocked && lock.provenance && (
              <GitOpsSourceBadge provenance={lock.provenance} />
            )}
            <div>
              <p className="font-medium text-foreground">{sat.name}</p>
            </div>
          </div>
        );
      },
    },
    {
      id: "region",
      header: "Region",
      sortValue: (sat) => sat.region,
      searchValue: (sat) => sat.region,
      cell: (sat) => (
        <div
          className="flex max-w-[16rem] items-center gap-1.5 whitespace-nowrap text-sm text-muted-foreground"
          title={sat.region}
        >
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{sat.region}</span>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortValue: (sat) => sat.status,
      searchValue: (sat) => sat.status,
      cell: (sat) => {
        const lastSeen = formatRelativeTime(sat.lastHeartbeatAt);
        return (
          <div className="flex flex-col gap-1">
            <SatelliteStatusBadge status={sat.status} />
            {lastSeen && (
              <span className="text-xs text-muted-foreground">
                Last seen {lastSeen}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "version",
      header: "Version",
      sortValue: (sat) => sat.version ?? "",
      searchValue: (sat) => sat.version ?? "",
      cell: (sat) => (
        <span className="text-sm text-muted-foreground font-mono tabular-nums">
          {sat.version ?? "—"}
        </span>
      ),
    },
    {
      id: "capabilities",
      header: "Capabilities",
      desktopOnly: true,
      searchValue: (sat) => sat.capabilities.join(" "),
      cell: (sat) => (
        <div className="space-y-2">
          <CapabilityBadges capabilities={sat.capabilities} />
          <StrategyReadinessList strategyReadiness={sat.strategyReadiness} />
        </div>
      ),
    },
    {
      // Following is personal, so every reader gets it (not only managers).
      id: "follow",
      header: <span className="sr-only">Follow</span>,
      width: "3rem",
      cell: (sat) => (
        <FollowButton
          target={satelliteTarget}
          resourceKey={sat.id}
          label={sat.name}
          compact
        />
      ),
    },
  ];
  const actionsColumn: DataTableColumn<SatelliteWithStatus> = {
      id: "actions",
      header: "Actions",
      width: "5rem",
      cell: (sat) => {
        const lock = getLock({ kind: "Satellite", entityId: sat.id });
        return (
          <RowActions>
            <RowAction
              icon={Pencil}
              label={`Edit ${sat.name}`}
              disabled={lock.isLocked}
              title={lock.isLocked ? "Managed by GitOps" : "Edit satellite"}
              onClick={() => setEditTarget(sat)}
            />
            <RowActionMenu
              label={`More actions for ${sat.name}`}
              items={[
                {
                  label: "Rotate token",
                  icon: KeyRound,
                  onClick: () => setRotateTarget(sat),
                },
                {
                  label: "Delete satellite",
                  icon: Trash,
                  tone: "destructive",
                  disabled: lock.isLocked,
                  onClick: () => void handleDelete(sat),
                },
              ]}
            />
          </RowActions>
        );
      },
  };
  // Read-only viewers get the list and status without the action column.
  const columns = canManage ? [...baseColumns, actionsColumn] : baseColumns;

  // The create action lives in the header as the structural `createAction`;
  // while the list is empty the empty state (`ownsCreateAction`) carries it
  // instead, so the button shows once.
  const createAction = (
    <Tip
      plugin={satellitePluginMetadata}
      id="create"
      gate={{ procedure: SatelliteApi.contract.createSatellite }}
      title="Run checks from anywhere"
      description="A satellite is a small Checkstack agent you deploy somewhere this server can't reach directly, such as another region, a customer site or an air-gapped network. Once registered, you can pin specific health checks to it."
      side="bottom"
      align="end"
    >
      <Button onClick={() => setCreateOpen(true)}>
        <Plus className="h-4 w-4 mr-2" />
        Add satellite
      </Button>
    </Tip>
  );

  return (
    <SettingsPageLayout
      width="table"
      title="Satellites"
      description="Run health checks from other networks and regions."
      loading={accessLoading}
      allowed={canRead}
      actions={
        /* Connectivity of every satellite, including ones added later. */
        <FollowButton everything alertType={satelliteAlertType} />
      }
      createAction={canManage ? createAction : undefined}
    >
      <SettingsSection
        id="satellites"
        title="Registered satellites"
        description="Each satellite with its status, region and version, and which checks it can run."
      >
        {satelliteList.length > 0 && (
          <div className="mb-4">
            <FleetSummaryStrip satellites={satelliteList} />
          </div>
        )}

        <div>
          <QueryBoundary
            query={satellitesQuery}
            resource="satellites"
            loading={<div className="p-12 flex justify-center">
              <LoadingSpinner />
            </div>}
            empty={<EmptyState
              icon={<Satellite className="size-10" />}
              title="Run checks from another network"
              description="A satellite is a small Checkstack agent you install where this server cannot reach, such as another region or a customer site. It runs checks there and reports back."
              steps={[
                "Add a satellite to get a setup key.",
                "Start the satellite on the other machine with that key.",
                "Choose which health checks run there.",
              ]}
              actions={canManage ? createAction : undefined}
              ownsCreateAction
            />}
            isEmpty={(data) => data.satellites.length === 0}
          >
            {() => (<FollowStatesProvider items={followItems}><DataTable
              data={satelliteList}
              columns={columns}
              getRowId={(sat) => sat.id}
              defaultSort={{ columnId: "name", direction: "asc" }}
              searchPlaceholder="Search satellites..."
              // Inside the opaque SettingsSection: no second panel surface.
              surface={false}
              noResultsState={
                <ListEmptyState
                  resource="satellites"
                  description="No satellites match the current search."
                />
              }
              renderMobileCard={(sat) => (
                <SatelliteMobileCard
                  satellite={sat}
                  lock={getLock({ kind: "Satellite", entityId: sat.id })}
                  onEdit={canManage ? setEditTarget : undefined}
                  onRotate={canManage ? setRotateTarget : undefined}
                  onDelete={canManage ? (sat) => void handleDelete(sat) : undefined}
                />
              )}
            /></FollowStatesProvider>)}
          </QueryBoundary>
        </div>
      </SettingsSection>

      <CreateSatelliteDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => void refetch()}
      />

      <EditSatelliteDialog
        satellite={editTarget}
        onClose={() => setEditTarget(undefined)}
        onUpdated={() => void refetch()}
      />

      <RotateSatelliteTokenDialog
        satellite={rotateTarget}
        onClose={() => setRotateTarget(undefined)}
        onRotated={() => void refetch()}
      />
    </SettingsPageLayout>
  );
};

export const SatelliteListPage = wrapInSuspense(SatelliteListPageContent);
