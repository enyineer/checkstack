import React from "react";
import { useNavigate, useParams } from "react-router";
import { LayoutDashboard } from "lucide-react";
import {
  accessApiRef,
  useApi,
  useKioskMode,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { CatalogApi, catalogResourceTypes } from "@checkstack/catalog-common";
import {
  MissingAccessNotice,
  ResourceManagedBy,
} from "@checkstack/auth-frontend";
import {
  DashboardsApi,
  dashboardsResourceTypes,
  dashboardsRoutes,
  type Dashboard,
} from "@checkstack/dashboards-common";
import { EmptyState, PageLayout, toastError, toastSuccess, useToast } from "@checkstack/ui";
import { DashboardView, type DashboardViewProps } from "../components/DashboardView";
import { HomeMenu } from "../components/HomeMenu";

/**
 * A stored dashboard with its save/delete wired to the contract's gated
 * mutations (the verdicts come from the procedures' instanceAccess modes).
 */
export const StoredDashboardView: React.FC<
  Pick<DashboardViewProps, "dashboard" | "systemName" | "variant" | "titleBadge"> & {
    /** Where to go after deleting it. */
    onDeleted?: () => void;
    /** Extra header actions before the home menu (Home's view switch). */
    leadingActions?: React.ReactNode;
  }
> = ({ dashboard, systemName, variant, titleBadge, onDeleted, leadingActions }) => {
  const client = usePluginClient(DashboardsApi);
  const toast = useToast();
  const updateMutation = client.updateDashboard.useGatedMutation({
    gateInput: { id: dashboard.id },
    onSuccess: () => toastSuccess(toast, "Dashboard saved"),
    onError: (error) => toastError(toast, "Failed to save dashboard", error),
  });
  const deleteMutation = client.deleteDashboard.useGatedMutation({
    gateInput: { id: dashboard.id },
    onSuccess: () => {
      toastSuccess(toast, "Dashboard deleted");
      onDeleted?.();
    },
    onError: (error) => toastError(toast, "Failed to delete dashboard", error),
  });
  const save = async (draft: Dashboard) => {
    await updateMutation.mutateAsync({
      id: draft.id,
      title: draft.title,
      description: draft.description,
      tags: draft.tags,
      panels: draft.panels,
      settings: draft.settings,
      visibility: draft.visibility,
      visibleRoleIds: draft.visibleRoleIds,
    });
  };
  // A system dashboard follows its system's teams (configuration: a role on the
  // system); a global dashboard is governed by its own grants only.
  const inheritedFrom = dashboard.systemId
    ? {
        parentType: catalogResourceTypes.system,
        parentIds: [dashboard.systemId],
        kind: "configuration" as const,
      }
    : undefined;
  const showAccess = variant === "page";
  return (
    <>
    {showAccess && !updateMutation.accessLoading && !updateMutation.allowed && (
      <div className="mb-3">
        <MissingAccessNotice
          subject="this dashboard"
          action="edit"
          resourceType={dashboardsResourceTypes.dashboard}
          resourceId={dashboard.id}
          inheritedFrom={inheritedFrom}
        />
      </div>
    )}
    {showAccess && (
      <div className="mb-3">
        <ResourceManagedBy
          resourceType={dashboardsResourceTypes.dashboard}
          resourceId={dashboard.id}
          inheritedFrom={inheritedFrom}
        />
      </div>
    )}
    <DashboardView
      dashboard={dashboard}
      systemName={systemName}
      variant={variant}
      titleBadge={titleBadge}
      canEdit={updateMutation.allowed}
      saving={updateMutation.isPending}
      onSave={save}
      onDelete={deleteMutation.allowed ? () => deleteMutation.mutate({ id: dashboard.id }) : undefined}
      deleting={deleteMutation.isPending}
      extraActions={
        <>
          {leadingActions}
          <HomeMenu dashboardId={dashboard.id} />
        </>
      }
    />
    </>
  );
};

/** Route component: loads the dashboard (and its system's name). */
export const DashboardPage: React.FC = () => {
  const { dashboardId = "" } = useParams();
  // Wall mode (`?kiosk`, the route declares `kiosk: true`): read-only view.
  const kiosk = useKioskMode();
  const navigate = useNavigate();
  const client = usePluginClient(DashboardsApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const { allowed, loading: accessLoading } = accessApi.useSurfaceAccess(
    DashboardsApi.contract.getDashboard,
  );

  // gcTime 0: edit mode seeds a draft from this query; never serve a stale copy.
  const { data: dashboard, isLoading } = client.getDashboard.useQuery(
    { id: dashboardId },
    { enabled: dashboardId !== "", gcTime: 0 },
  );
  const { data: system } = catalogClient.getSystem.useQuery(
    { systemId: dashboard?.systemId ?? "" },
    { enabled: !!dashboard?.systemId },
  );

  if (!isLoading && !dashboard) {
    return (
      <PageLayout title="Dashboard not found" allowed={allowed} loading={accessLoading}>
        <EmptyState
          icon={<LayoutDashboard className="h-10 w-10" />}
          title="Dashboard not found"
          description="It may have been deleted, or it is not shared with you."
        />
      </PageLayout>
    );
  }
  if (!dashboard) {
    return (
      <PageLayout title="Dashboard" loading>
        {null}
      </PageLayout>
    );
  }
  // Remount per dashboard so a different dashboard re-seeds view state.
  return (
    <StoredDashboardView
      key={dashboard.id}
      dashboard={dashboard}
      systemName={system?.name}
      variant={kiosk.active ? "kiosk" : "page"}
      onDeleted={() => navigate(resolveRoute(dashboardsRoutes.routes.list, {}))}
    />
  );
};
