import React, { useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, PinOff } from "lucide-react";
import {
  accessApiRef,
  useApi,
  useKioskMode,
  usePluginClient,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { resolveRoute, CHANGES_SAVED, loadErrorText } from "@checkstack/common";
import {
  DashboardsApi,
  dashboardsRoutes,
  type DashboardSummary,
} from "@checkstack/dashboards-common";
import {
  QueryErrorState,
  SectionCard,
  SectionCardAction,
  SectionCardIconButton,
  SectionCardMessage,
  SectionCardSkeleton,
  SectionCardSubheading,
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
      <SectionCard title="Dashboard" headingLevel={3} hideTitle>
        <SectionCardMessage>This dashboard is no longer available.</SectionCardMessage>
      </SectionCard>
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

/**
 * One pinned dashboard: its name as the sub-heading, Open and the compact
 * reorder / unpin icon buttons on the same line, then its grid (whose widgets
 * bring their own section frames).
 */
const PinnedDashboard: React.FC<{
  dashboard: DashboardSummary;
  index: number;
  count: number;
  editable: boolean;
  pending: boolean;
  onMove: (delta: -1 | 1) => void;
  onUnpin: () => void;
}> = ({ dashboard, index, count, editable, pending, onMove, onUnpin }) => (
  <article className="space-y-2" aria-label={dashboard.title}>
    <div className="flex items-center gap-1">
      <SectionCardSubheading className="min-w-0 flex-1 truncate px-1 py-0 text-sm text-foreground">
        {dashboard.title}
      </SectionCardSubheading>
      <SectionCardAction
        to={resolveRoute(dashboardsRoutes.routes.view, { dashboardId: dashboard.id })}
        icon={<ChevronRight aria-hidden />}
        aria-label={`Open ${dashboard.title}`}
      >
        Open
      </SectionCardAction>
      {editable && (
        <>
          <SectionCardIconButton
            label={`Move ${dashboard.title} up`}
            icon={<ArrowUp />}
            disabled={pending || index === 0}
            onClick={() => onMove(-1)}
          />
          <SectionCardIconButton
            label={`Move ${dashboard.title} down`}
            icon={<ArrowDown />}
            disabled={pending || index === count - 1}
            onClick={() => onMove(1)}
          />
          <SectionCardIconButton
            label={`Unpin ${dashboard.title}`}
            icon={<PinOff />}
            disabled={pending}
            onClick={onUnpin}
          />
        </>
      )}
    </div>
    <PinnedDashboardBody id={dashboard.id} />
  </article>
);

/**
 * Home's "Your dashboards" section (`HomeSectionSlot`, lower band): the
 * dashboards the user pinned, in their order, else the ones pinned for
 * everyone, else a quiet invitation to pin one. Guests see nothing. While Home
 * is red (`collapsed`) it folds to its header ("Your dashboards, 2 pinned").
 */
export const PinnedDashboardsSection: React.FC<HomeSectionContext> = ({
  collapsed,
  setCollapsed,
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
  // "Add a dashboard" lead nowhere (UX critic M2). Same query as the Explore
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
    // The frame of the most common answer (the quiet "pin a dashboard"
    // invitation: a header and one message row), so it resolving moves nothing.
    return <SectionCardSkeleton title="Your dashboards" rows={1} />;
  }

  if (home.error) {
    return (
      <SectionCard title="Your dashboards">
        <SectionCardMessage
          kind="error"
          action={
            <SectionCardAction onClick={() => void home.refetch()}>Try again</SectionCardAction>
          }
        >
          {loadErrorText({ thing: "your dashboards" })}
        </SectionCardMessage>
      </SectionCard>
    );
  }

  const dashboards = home.pins?.dashboards ?? [];
  const source = home.pins?.source ?? "none";
  const editable = !kiosk.active;
  if (dashboards.length === 0 && (!editable || (!canBrowse && !home.canSetGlobal))) {
    return null;
  }
  // Nothing pinned: nothing to say while Home is red.
  if (collapsed && dashboards.length === 0) return null;
  const ids = home.pinnedIds;

  const pin = async (picked: string[]) => {
    await home.saveMine(addPins({ ids, add: picked }));
    toastSuccess(toast, picked.length > 1 ? "Dashboards pinned to your Home." : "Dashboard pinned to your Home.");
  };
  const unpin = async (dashboard: DashboardSummary) => {
    await home.saveMine(removePin({ ids, id: dashboard.id }));
    toastSuccess(toast, `"${dashboard.title}" unpinned from your Home.`);
  };
  const move = async (id: string, delta: -1 | 1) => {
    await home.saveMine(movePin({ ids, id, delta }));
  };
  const reset = async () => {
    await home.resetMine();
    toastSuccess(toast, "Your Home shows the default dashboards again.");
  };

  const showAdd = editable && canBrowse && canAddPins({ ids });
  const showReset = editable && source === "user" && home.globalIds.length > 0;
  const showGlobal = editable && home.canSetGlobal && !noneExist;
  const showAddAnother = showAdd && dashboards.length > 0;
  const footer =
    showAddAnother || showReset ? (
      <>
        {showReset && (
          <SectionCardAction
            disabled={home.pending}
            onClick={() => void reset().catch(() => {})}
          >
            Reset to the default
          </SectionCardAction>
        )}
        {showAddAnother && (
          <SectionCardAction onClick={() => setPickerOpen(true)}>
            Add another dashboard
          </SectionCardAction>
        )}
      </>
    ) : undefined;

  return (
    <SectionCard
      title="Your dashboards"
      variant={dashboards.length > 0 ? "group" : "card"}
      collapsible
      collapsed={collapsed}
      onCollapsedChange={setCollapsed}
      summary={`${dashboards.length} pinned`}
      meta={
        source === "global" && dashboards.length > 0
          ? "Pinned for everyone by your admins"
          : undefined
      }
      action={
        showGlobal && (
          <SectionCardAction onClick={() => setGlobalOpen(true)}>
            Pin for everyone…
          </SectionCardAction>
        )
      }
      footer={footer}
    >
      {dashboards.length === 0 ? (
        available.state === "error" ? (
          <SectionCardMessage
            kind="error"
            action={
              <SectionCardAction onClick={() => void available.refetch()}>
                Try again
              </SectionCardAction>
            }
          >
            {loadErrorText({ thing: "the dashboards" })}
          </SectionCardMessage>
        ) : noneExist ? (
          <SectionCardMessage
            action={
              <SectionCardAction to={resolveRoute(dashboardsRoutes.routes.list)}>
                Dashboards
              </SectionCardAction>
            }
          >
            <span className="font-medium text-foreground">No dashboards yet</span>
            {" · "}
            Build one, then pin it here.
          </SectionCardMessage>
        ) : (
          <SectionCardMessage
            action={
              canBrowse ? (
                <SectionCardAction onClick={() => setPickerOpen(true)}>
                  Add a dashboard
                </SectionCardAction>
              ) : undefined
            }
          >
            <span className="font-medium text-foreground">
              Add a dashboard to your home
            </span>
            {" · "}
            Pin any dashboard here, below what needs attention. Only you see this.
          </SectionCardMessage>
        )
      ) : (
        dashboards.map((dashboard, index) => (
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
        ))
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
            toastSuccess(toast, CHANGES_SAVED);
          }}
        />
      )}
    </SectionCard>
  );
};
