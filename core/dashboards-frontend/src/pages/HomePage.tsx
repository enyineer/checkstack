import React, { useMemo } from "react";
import {
  accessApiRef,
  useApi,
  useKioskMode,
  usePluginClient,
  type HomeViewSlot,
  type SlotContext,
} from "@checkstack/frontend-api";
import {
  DashboardsApi,
  dashboardsAccess,
  type Dashboard,
  type HomeDashboardSource,
} from "@checkstack/dashboards-common";
import { Badge, Skeleton, toastError, toastSuccess, useToast } from "@checkstack/ui";
import { DashboardView } from "../components/DashboardView";
import { HomeMenu } from "../components/HomeMenu";
import { useDashboardWidgets } from "../hooks/widgets";
import { buildDefaultHomeDashboard } from "../lib/home";
import { StoredDashboardView } from "./DashboardPage";

const SOURCE_LABEL: Record<HomeDashboardSource, string> = {
  user: "Your home",
  global: "Organization home",
  default: "Default home",
};

const SourceBadge: React.FC<{ source: HomeDashboardSource }> = ({ source }) => (
  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
    {SOURCE_LABEL[source]}
  </Badge>
);

/**
 * The built-in home layout, rendered as an (unsaved) dashboard of widgets.
 * Customizing it saves a real global dashboard and makes it everyone's home,
 * so the default itself becomes a configurable dashboard.
 */
const DefaultHome: React.FC<{
  dashboard: Dashboard;
  canManageHome: boolean;
  /**
   * Whether the visitor can pick a home dashboard: it needs the dashboard read
   * rule (and an account), so anonymous visitors get no home menu.
   */
  canChooseHome: boolean;
  viewSwitch: React.ReactNode;
  kiosk: boolean;
}> = ({ dashboard, canManageHome, canChooseHome, viewSwitch, kiosk }) => {
  const client = usePluginClient(DashboardsApi);
  const toast = useToast();
  const createMutation = client.createDashboard.useMutation({
    onError: (error) => toastError(toast, "Failed to save the home dashboard", error),
  });
  const setGlobal = client.setGlobalHomeDashboard.useMutation({
    onError: (error) => toastError(toast, "Failed to set the home dashboard", error),
  });
  const save = async (draft: Dashboard) => {
    const created = await createMutation.mutateAsync({
      title: draft.title,
      description: draft.description ?? undefined,
      tags: draft.tags,
      panels: draft.panels,
      settings: draft.settings,
      visibility: draft.visibility,
      visibleRoleIds: draft.visibleRoleIds,
    });
    await setGlobal.mutateAsync({ dashboardId: created.id });
    toastSuccess(toast, "Home dashboard saved for everyone");
  };
  return (
    <DashboardView
      dashboard={dashboard}
      variant={kiosk ? "kiosk" : "home"}
      titleBadge={<SourceBadge source="default" />}
      canEdit={canManageHome && !kiosk}
      saving={createMutation.isPending || setGlobal.isPending}
      onSave={save}
      extraActions={
        <>
          {viewSwitch}
          {canChooseHome && <HomeMenu dashboardId={null} />}
        </>
      }
    />
  );
};

/**
 * Home's "Dashboard" view (`/?view=dashboard`): the caller's home dashboard.
 * `viewSwitch` (from the shell) sits in the header next to the home menu.
 */
export const HomePage: React.FC<SlotContext<typeof HomeViewSlot>> = ({
  viewSwitch,
}) => {
  const client = usePluginClient(DashboardsApi);
  const accessApi = useApi(accessApiRef);
  // Derived from the procedure the page calls, so a team grant counts.
  const { allowed: canRead } = accessApi.useSurfaceAccess(
    DashboardsApi.contract.getHomeDashboard,
  );
  // Saving the built-in layout creates a global dashboard and sets it as
  // everyone's home: that needs the global manage rule AND the organization
  // home rule (an admin setting).
  const { allowed: canBuild } = accessApi.useAccess(dashboardsAccess.dashboard.manage);
  const { allowed: canSetHome } = accessApi.useProcedureAccess(
    DashboardsApi.contract.setGlobalHomeDashboard,
  );
  const canManageHome = canBuild && canSetHome;
  const widgets = useDashboardWidgets();
  // Wall mode (`/?kiosk&view=dashboard`): the read-only kiosk layout.
  const kiosk = useKioskMode();

  // gcTime 0: a customize draft seeds from this query; never serve a stale copy.
  const { data: home, isLoading } = client.getHomeDashboard.useQuery({}, { enabled: canRead, gcTime: 0 });

  const widgetKey = [...widgets.keys()].join("|");
  const defaultHome = useMemo(
    () => buildDefaultHomeDashboard({ widgets: [...widgets.values()] }),
    [widgets],
  );

  if (canRead && isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (home?.dashboard) {
    return (
      <StoredDashboardView
        key={home.dashboard.id}
        dashboard={home.dashboard}
        variant={kiosk.active ? "kiosk" : "home"}
        titleBadge={<SourceBadge source={home.source} />}
        leadingActions={viewSwitch}
      />
    );
  }
  return (
    <DefaultHome
      key={widgetKey}
      dashboard={defaultHome}
      canManageHome={canManageHome && canRead}
      canChooseHome={canRead}
      viewSwitch={viewSwitch}
      kiosk={kiosk.active}
    />
  );
};
