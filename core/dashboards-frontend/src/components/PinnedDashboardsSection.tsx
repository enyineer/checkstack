import React, { useState } from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowUp, ExternalLink, PinOff, Plus, RotateCcw, Users } from "lucide-react";
import {
  accessApiRef,
  useApi,
  useKioskMode,
  usePluginClient,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  DashboardsApi,
  dashboardsRoutes,
  type DashboardSummary,
} from "@checkstack/dashboards-common";
import {
  Button,
  CollapsedSectionRow,
  QueryErrorState,
  Skeleton,
  toastSuccess,
  useToast,
} from "@checkstack/ui";
import { useHomePins } from "../hooks/useHomePins";
import { addPins, canAddPins, movePin, removePin } from "../lib/home-pins";
import { DashboardView } from "./DashboardView";
import { GlobalPinsDialog } from "./GlobalPinsDialog";
import { PinDashboardsDialog } from "./PinDashboardsDialog";

/** The grid of one pinned dashboard (loaded on its own, read-only). */
const PinnedDashboardBody: React.FC<{ id: string }> = ({ id }) => {
  const client = usePluginClient(DashboardsApi);
  const read = client.getDashboard.useGatedQuery({ id });
  if (read.state === "loading") return <Skeleton className="h-48 w-full" />;
  if (read.state === "error") {
    return (
      <QueryErrorState
        error={read.error}
        onRetry={() => void read.refetch()}
        resource="this dashboard"
      />
    );
  }
  const dashboard = read.state === "ready" ? read.data : undefined;
  if (!dashboard) {
    return (
      <p className="rounded-md border border-border bg-card px-3 py-4 text-sm text-muted-foreground">
        This dashboard is no longer available.
      </p>
    );
  }
  return (
    <DashboardView
      dashboard={dashboard}
      variant="pinned"
      canEdit={false}
      saving={false}
      onSave={async () => {}}
    />
  );
};

/** One pinned dashboard: its title, Open, reorder and Unpin, then its grid. */
const PinnedDashboard: React.FC<{
  dashboard: DashboardSummary;
  index: number;
  count: number;
  editable: boolean;
  pending: boolean;
  onMove: (delta: -1 | 1) => void;
  onUnpin: () => void;
}> = ({ dashboard, index, count, editable, pending, onMove, onUnpin }) => (
  <article className="space-y-3" aria-label={dashboard.title}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="min-w-0 truncate text-base font-semibold text-foreground">
        {dashboard.title}
      </h3>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" className="gap-1.5" asChild>
          <Link to={resolveRoute(dashboardsRoutes.routes.view, { dashboardId: dashboard.id })}>
            <ExternalLink className="h-4 w-4" />
            Open
          </Link>
        </Button>
        {editable && (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Move ${dashboard.title} up`}
              disabled={pending || index === 0}
              onClick={() => onMove(-1)}
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Move ${dashboard.title} down`}
              disabled={pending || index === count - 1}
              onClick={() => onMove(1)}
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5"
              disabled={pending}
              onClick={onUnpin}
            >
              <PinOff className="h-4 w-4" />
              Unpin
            </Button>
          </>
        )}
      </div>
    </div>
    <PinnedDashboardBody id={dashboard.id} />
  </article>
);

/**
 * Home's "Your dashboards" section (`HomeSectionSlot`, lower band): the
 * dashboards the user pinned, in their order, else the ones pinned for
 * everyone, else a quiet invitation to pin one. Guests see nothing. While Home
 * is red (`collapsed`) it folds to one line ("Your dashboards, 2 pinned").
 */
export const PinnedDashboardsSection: React.FC<HomeSectionContext> = ({
  collapsed,
  expand,
}) => {
  const home = useHomePins();
  const accessApi = useApi(accessApiRef);
  // Picking needs the list of dashboards the caller can open.
  const { allowed: canBrowse } = accessApi.useProcedureAccess(
    DashboardsApi.contract.listDashboards,
  );
  const kiosk = useKioskMode();
  const toast = useToast();
  // Whether any dashboard exists to pin: with none, "Pin for everyone" and
  // "Add dashboard" lead nowhere (UX critic M2). Same query as the Explore
  // landing stat, so it is shared from the cache.
  const dashboardsClient = usePluginClient(DashboardsApi);
  const available = dashboardsClient.listDashboards.useGatedQuery();
  // Only a READY empty list means "none exist"; a failed or denied read
  // falls back to the plain invitation, never "No dashboards yet".
  const noneExist =
    available.state === "ready" && available.data.dashboards.length === 0;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [globalOpen, setGlobalOpen] = useState(false);

  if (!home.signedIn) return null;
  if (home.loading) {
    return (
      <section className="max-w-5xl space-y-3">
        <Skeleton className="h-7 w-48" />
        {/* The height of the most common answer (the quiet "pin a dashboard"
            invitation, 122px in all), so it resolving moves nothing. */}
        <Skeleton className="h-[82px] w-full" />
      </section>
    );
  }

  if (home.error) {
    return (
      <section className="max-w-5xl space-y-3" aria-labelledby="home-pinned-dashboards">
        <h2
          id="home-pinned-dashboards"
          className="text-lg font-semibold tracking-tight text-foreground"
        >
          Your dashboards
        </h2>
        <QueryErrorState
          error={home.error}
          onRetry={() => void home.refetch()}
          resource="your dashboards"
        />
      </section>
    );
  }

  const dashboards = home.pins?.dashboards ?? [];
  const source = home.pins?.source ?? "none";
  const editable = !kiosk.active;
  if (dashboards.length === 0 && (!editable || (!canBrowse && !home.canSetGlobal))) {
    return null;
  }
  if (collapsed) {
    // Nothing pinned: nothing to say while Home is red.
    if (dashboards.length === 0) return null;
    return (
      <CollapsedSectionRow
        title="Your dashboards"
        summary={`${dashboards.length} pinned`}
        onExpand={expand}
      />
    );
  }
  const ids = home.pinnedIds;

  const pin = async (picked: string[]) => {
    await home.saveMine(addPins({ ids, add: picked }));
    toastSuccess(toast, picked.length > 1 ? "Dashboards pinned to your Home" : "Dashboard pinned to your Home");
  };
  const unpin = async (dashboard: DashboardSummary) => {
    await home.saveMine(removePin({ ids, id: dashboard.id }));
    toastSuccess(toast, `"${dashboard.title}" unpinned from your Home`);
  };
  const move = async (id: string, delta: -1 | 1) => {
    await home.saveMine(movePin({ ids, id, delta }));
  };
  const reset = async () => {
    await home.resetMine();
    toastSuccess(toast, "Your Home shows the default dashboards again");
  };

  return (
    <section className="max-w-5xl space-y-4" aria-labelledby="home-pinned-dashboards">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h2
            id="home-pinned-dashboards"
            className="text-lg font-semibold tracking-tight text-foreground"
          >
            Your dashboards
          </h2>
          {source === "global" && dashboards.length > 0 && (
            <p className="text-sm text-muted-foreground">Pinned for everyone by your admins</p>
          )}
        </div>
        {editable && (
          <div className="flex flex-wrap items-center gap-2">
            {source === "user" && home.globalIds.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5"
                disabled={home.pending}
                onClick={() => void reset().catch(() => {})}
              >
                <RotateCcw className="h-4 w-4" />
                Reset to the default
              </Button>
            )}
            {home.canSetGlobal && !noneExist && (
              <Button
                variant="secondary"
                size="sm"
                className="gap-1.5"
                onClick={() => setGlobalOpen(true)}
              >
                <Users className="h-4 w-4" />
                Pin for everyone…
              </Button>
            )}
          </div>
        )}
      </div>

      {dashboards.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border bg-card p-5">
          {available.state === "error" ? (
            <p className="text-sm text-muted-foreground">
              Dashboards could not be loaded.{" "}
              <button
                type="button"
                className="text-link underline-offset-2 hover:underline"
                onClick={() => void available.refetch()}
              >
                Retry
              </button>
            </p>
          ) : noneExist ? (
            <div>
              <p className="font-medium text-foreground">No dashboards yet</p>
              <p className="text-sm text-muted-foreground">
                Build one under{" "}
                <Link
                  to={resolveRoute(dashboardsRoutes.routes.list)}
                  className="text-link underline-offset-2 hover:underline"
                >
                  Dashboards
                </Link>
                , then pin it here.
              </p>
            </div>
          ) : (
            <div>
              <p className="font-medium text-foreground">Add a dashboard to your home</p>
              <p className="text-sm text-muted-foreground">
                Pin any dashboard here, below what needs attention. Only you see this.
              </p>
            </div>
          )}
          {canBrowse && !noneExist && (
            <Button size="sm" className="gap-1.5" onClick={() => setPickerOpen(true)}>
              <Plus className="h-4 w-4" />
              Add dashboard
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {dashboards.map((dashboard, index) => (
            <PinnedDashboard
              key={dashboard.id}
              dashboard={dashboard}
              index={index}
              count={dashboards.length}
              editable={editable}
              pending={home.pending}
              onMove={(delta) => void move(dashboard.id, delta).catch(() => {})}
              onUnpin={() => void unpin(dashboard).catch(() => {})}
            />
          ))}
          {editable && canBrowse && canAddPins({ ids }) && (
            <Button
              variant="secondary"
              size="sm"
              className="gap-1.5"
              onClick={() => setPickerOpen(true)}
            >
              <Plus className="h-4 w-4" />
              Add another dashboard
            </Button>
          )}
        </div>
      )}

      <PinDashboardsDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        title="Pin dashboards to your home"
        description={
          source === "global"
            ? "They are added below the dashboards pinned for everyone. From then on your Home shows your own list."
            : "They show on your Home below what needs attention, in the order you pin them."
        }
        pinnedIds={ids}
        pending={home.pending}
        onPick={pin}
      />
      {home.canSetGlobal && (
        <GlobalPinsDialog
          open={globalOpen}
          onOpenChange={setGlobalOpen}
          current={home.pins?.globalDashboards ?? []}
          pending={home.pending}
          onSave={async (next) => {
            await home.saveGlobal(next);
            toastSuccess(toast, "Pins for everyone saved");
          }}
        />
      )}
    </section>
  );
};
