import { doneText } from "@checkstack/common";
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
  EmptyState,
  DataTable,
  type ListColumns,
  useConfirm,
  SettingsPageLayout,
  formatRelativeTime,
  QueryBoundary,
} from "@checkstack/ui";
import { Plus, Satellite, MapPin, KeyRound } from "lucide-react";
import { SatelliteStatusBadge } from "../components/SatelliteStatusBadge";
import { CapabilityBadges } from "../components/CapabilityBadges";
import { StrategyReadinessList } from "../components/StrategyReadinessList";
import { FleetSummaryStrip } from "../components/FleetSummaryStrip";
import { CreateSatelliteDialog } from "../components/CreateSatelliteDialog";
import { EditSatelliteDialog } from "../components/EditSatelliteDialog";
import {
  SatelliteTokenDialog,
  type SatelliteCredentials,
} from "../components/SatelliteTokenDialog";
import {
  GIT_MANAGED_REASON,
  useProvenanceLocks,
  GitOpsSourceBadge,
} from "@checkstack/gitops-frontend";

const STATUS_OPTIONS = [
  { value: "online", label: "Online" },
  { value: "offline", label: "Offline" },
] as const;

const SatelliteListPageContent: React.FC = () => {
  const satelliteClient = usePluginClient(SatelliteApi);
  const accessApi = useApi(accessApiRef);

  // The page is a READ surface (list + status); create / edit / replace token /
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
  // The token that replaces an old one, until the dialog that shows it closes.
  const [newToken, setNewToken] = useState<SatelliteCredentials | undefined>();

  const { getLock } = useProvenanceLocks();

  const satellitesQuery = satelliteClient.listSatellites.useGatedQuery();
  const { refetch } = satellitesQuery;
  // Rows only for a ready read: the empty, error and denied states are the
  // QueryBoundary's below.
  const satellites = readyData(satellitesQuery);

  const deleteMutation = satelliteClient.deleteSatellite.useMutation({
    toast: { ok: doneText({ thing: "Satellite", done: "deleted" }), fail: "Could not delete the satellite" },
    onSuccess: () => {
      void refetch();
    },
  });

  const handleDelete = async (satellite: SatelliteWithStatus) => {
    const confirmed = await confirm.confirmDelete({
      type: "satellite",
      name: satellite.name,
      loses: "It is taken out of every health check that runs on it. Telemetry sources that run on it stop until you choose where they run.",
    });
    if (confirmed) deleteMutation.mutate({ id: satellite.id });
  };

  // Its failure shows in the question, the new token in its own dialog.
  const replaceTokenMutation = satelliteClient.rotateSatelliteToken.useMutation();
  const handleReplaceToken = async (satellite: SatelliteWithStatus) => {
    let issued: SatelliteCredentials | undefined;
    const replaced = await confirm.confirmAction({
      action: "replace",
      type: "token",
      name: `the token of ${satellite.name}`,
      effect: "The old token stops working at once. The satellite stays offline until it runs with the new one.",
      run: async () => {
        const { token, imageTag } = await replaceTokenMutation.mutateAsync({ id: satellite.id });
        issued = { clientId: satellite.id, token, imageTag };
      },
    });
    if (!replaced) return;
    setNewToken(issued);
    void refetch();
  };

  const satelliteList = useMemo(() => satellites?.satellites ?? [], [satellites]);
  // Every row's Follow button reads its state from ONE request.
  const followItems = useMemo(
    () => satelliteList.map((sat) => followRef(satelliteTarget, sat.id)),
    [satelliteList],
  );

  const columns: ListColumns<SatelliteWithStatus> = {
    name: {
      text: (sat) => sat.name,
      badge: (sat) => {
        const lock = getLock({ kind: "Satellite", entityId: sat.id });
        return lock.isLocked && lock.provenance ? (
          <GitOpsSourceBadge provenance={lock.provenance} />
        ) : undefined;
      },
    },
    status: {
      sortValue: (sat) => sat.status,
      filterValue: (sat) => sat.status,
      filterOptions: STATUS_OPTIONS,
      width: "9rem",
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
    facts: [
      {
        id: "region",
        header: "Region",
        priority: "high",
        card: true,
        width: "10rem",
        sortValue: (sat) => sat.region,
        searchValue: (sat) => sat.region,
        cell: (sat) => (
          <span className="flex items-center gap-1.5 text-muted-foreground" title={sat.region}>
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{sat.region}</span>
          </span>
        ),
      },
      {
        id: "version",
        header: "Version",
        priority: "medium",
        card: true,
        width: "8rem",
        sortValue: (sat) => sat.version ?? "",
        searchValue: (sat) => sat.version ?? "",
        // Unknown until it connected once: a phone card then leaves the line out.
        cell: (sat) =>
          sat.version === undefined ? undefined : (
            <span className="font-mono tabular-nums text-muted-foreground">{sat.version}</span>
          ),
      },
      {
        id: "capabilities",
        header: "Extra features",
        priority: "low",
        card: true,
        width: "16rem",
        searchValue: (sat) => sat.capabilities.join(" "),
        cell: (sat) => (
          <div className="space-y-2">
            <CapabilityBadges capabilities={sat.capabilities} />
            <StrategyReadinessList satellite={sat} />
          </div>
        ),
      },
    ],
    // Following is personal, so every reader gets it (not only managers).
    actions: (sat) => {
      const follow = (
        <FollowButton
          target={satelliteTarget}
          resourceKey={sat.id}
          label={sat.name}
          compact
        />
      );
      if (!canManage) return { controls: follow };
      const locked = getLock({ kind: "Satellite", entityId: sat.id }).isLocked;
      const lockReason = locked ? GIT_MANAGED_REASON : undefined;
      return {
        controls: follow,
        primary: {
          kind: "edit",
          disabledReason: lockReason,
          onClick: () => setEditTarget(sat),
        },
        more: [
          {
            label: "Replace token",
            icon: KeyRound,
            onClick: () => void handleReplaceToken(sat),
          },
          {
            kind: "delete",
            disabledReason: lockReason,
            onClick: () => void handleDelete(sat),
          },
        ],
      };
    },
  };

  // The create action lives in the header as the structural `createAction`;
  // while the list is empty the empty state (`ownsCreateAction`) carries it
  // instead, so the button shows once.
  const createAction = (
    <Tip
      plugin={satellitePluginMetadata}
      id="create"
      gate={{ procedure: SatelliteApi.contract.createSatellite }}
      title="Run checks from anywhere"
      description="A satellite is a small Checkstack program you start where this server cannot reach, such as another region or a customer site. Then choose which health checks run there."
      side="bottom"
      align="end"
    >
      <Button onClick={() => setCreateOpen(true)}>
        <Plus className="h-4 w-4 mr-2" />
        New satellite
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
      <div id="section-satellites" className="scroll-mt-4 space-y-4">
        {satelliteList.length > 0 && (
          <FleetSummaryStrip satellites={satelliteList} />
        )}

        <div>
          <QueryBoundary
            query={satellitesQuery}
            resource="satellites"
            kind="table"
            empty={<EmptyState
              icon={<Satellite className="size-10" />}
              title="Run checks from another network"
              description="A satellite is a small Checkstack program you start where this server cannot reach, such as another region or a customer site. It runs checks there and reports back."
              steps={[
                "Create a satellite. You get its token and a ready-made command.",
                "Run the command on the other machine.",
                "Choose which health checks run there.",
              ]}
              actions={canManage ? createAction : undefined}
              ownsCreateAction
            />}
            isEmpty={(data) => data.satellites.length === 0}
          >
            {() => (<FollowStatesProvider items={followItems}><DataTable
              noun={{ singular: "satellite", plural: "satellites" }}
              data={satelliteList}
              columns={columns}
              getRowId={(sat) => sat.id}
              defaultSort={{ columnId: "name", direction: "asc" }}
            /></FollowStatesProvider>)}
          </QueryBoundary>
        </div>
      </div>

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

      {newToken && (
        <SatelliteTokenDialog {...newToken} replaced onClose={() => setNewToken(undefined)} />
      )}
    </SettingsPageLayout>
  );
};

export const SatelliteListPage = wrapInSuspense(SatelliteListPageContent);
