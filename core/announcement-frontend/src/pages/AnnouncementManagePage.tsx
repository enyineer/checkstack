import React, { useState } from "react";
import { useNavigate } from "react-router";
import { resolveRoute, doneText } from "@checkstack/common";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  AnnouncementApi,
  announcementAccess,
  announcementRoutes,
  announcementSeverityToKind,
  pluginMetadata as announcementPluginMetadata,
  type Announcement,
  type AnnouncementSeverity,
  type AnnouncementVisibility,
  type AnnouncementDisplayMode,
} from "@checkstack/announcement-common";
import { Tip } from "@checkstack/tips-frontend";
import { AnnouncementStatSummary } from "../components/AnnouncementStatSummary";
import {
  getAnnouncementStatus,
  announcementSeverityRank,
  announcementStatusRank,
} from "../components/announcementStatus.logic";
import {
  announcementFacetIds,
  DISPLAY_MODE_LABELS,
  SEVERITY_FILTER_OPTIONS,
  SEVERITY_LABELS,
  STATUS_FILTER_OPTIONS,
  VISIBILITY_FILTER_OPTIONS,
  VISIBILITY_LABELS,
} from "../components/announcementFacets";
import {
  SettingsPageLayout,
  StatusBadge,
  timeColumn,
  Button,
  LoadingSpinner,
  EmptyState,
  DataTable,
  type ListColumns,
  useDataTableFilters,
  useConfirm,
  QueryBoundary,
  type DataTableFacet,
} from "@checkstack/ui";
import {
  Plus,
  Megaphone,
  Eye,
  EyeOff,
  Monitor,
  LayoutDashboard,
  Columns,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { announcementContract } from "@checkstack/announcement-common";

// ---------------------------------------------------------------------------
// Status / severity badges
// ---------------------------------------------------------------------------

const STATUS_LABELS: Record<
  ReturnType<typeof getAnnouncementStatus>,
  string
> = {
  active: "Active",
  scheduled: "Scheduled",
  expired: "Expired",
  inactive: "Inactive",
};

/** Severity as glyph + word (critical down, warning degraded, info neutral). */
function SeverityBadge({ severity }: { severity: AnnouncementSeverity }) {
  return (
    <StatusBadge
      size="sm"
      status={announcementSeverityToKind({ severity })}
      label={SEVERITY_LABELS[severity]}
    />
  );
}

/** An icon with its caption beside it, so no column is icon-only. */
function IconWithLabel({
  icon: Icon,
  label,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
      <Icon className="h-4 w-4" />
      {label}
    </span>
  );
}

const DISPLAY_MODE_ICONS = {
  banner: Monitor,
  dashboard: LayoutDashboard,
  both: Columns,
} as const;

const VISIBILITY_ICONS = {
  all: Eye,
  authenticated: EyeOff,
} as const;

function DisplayModeIcon({ mode }: { mode: AnnouncementDisplayMode }) {
  return <IconWithLabel icon={DISPLAY_MODE_ICONS[mode]} label={DISPLAY_MODE_LABELS[mode]} />;
}

function VisibilityIcon({
  visibility,
}: {
  visibility: AnnouncementVisibility;
}) {
  return <IconWithLabel icon={VISIBILITY_ICONS[visibility]} label={VISIBILITY_LABELS[visibility]} />;
}

/**
 * The announcement's 1-based position in the operator-defined order, plus the
 * up/down controls that change it. Ends of the list and an in-flight reorder
 * disable the relevant buttons.
 *
 * The position is shown, not just implied by the row's place on screen, because
 * the table is sortable: under a Severity sort the arrows still move the row
 * within the PERSISTED order, and the number is what makes that visible.
 *
 * While a filter hides rows the controls are disabled outright - "move down"
 * would swap with a neighbor the operator cannot see, so the row would appear
 * not to move at all. Same rule as the catalog's Groups tab.
 */
function ReorderControls({
  index,
  count,
  disabled,
  filtered,
  onMove,
}: {
  index: number;
  count: number;
  disabled: boolean;
  filtered: boolean;
  onMove: (direction: -1 | 1) => void;
}) {
  const filteredTitle = filtered ? "Clear filters to reorder" : undefined;
  return (
    <div className="flex items-center gap-0.5">
      <span className="w-6 shrink-0 text-xs tabular-nums text-muted-foreground">
        {index + 1}
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Move up"
        title={filteredTitle ?? "Move up"}
        disabled={disabled || index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Move down"
        title={filteredTitle ?? "Move down"}
        disabled={disabled || index === count - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown className="h-4 w-4" />
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

const AnnouncementManageContent: React.FC = () => {
  const announcementClient = usePluginClient(AnnouncementApi);
  const accessApi = useApi(accessApiRef);

  const { allowed: canManage, loading: accessLoading } = accessApi.useAccess(
    announcementAccess.manage,
  );

  const confirm = useConfirm();
  const navigate = useNavigate();

  const announcementsQuery = announcementClient.listAllAnnouncements.useGatedQuery();
  const { refetch } = announcementsQuery;
  // Ready data only: the QueryBoundary below owns the denied / error ladder.
  const announcementsData = readyData(announcementsQuery);

  const deleteMutation = announcementClient.deleteAnnouncement.useMutation({
    toast: { ok: doneText({ thing: "Announcement", done: "deleted" }), fail: "Could not delete the announcement" },
    onSuccess: () => {
      void refetch();
    },
  });

  const reorderMutation = announcementClient.reorderAnnouncements.useMutation({
    toast: { fail: "Could not reorder the announcements" },
    onError: () => {
      // Revert the optimistic order back to the server's source of truth.
      void refetch();
    },
  });

  const announcements = announcementsData?.announcements ?? [];

  // Local, optimistically-ordered copy so the up/down arrows feel instant. It
  // re-syncs whenever the server data changes (create/delete/edit or another
  // operator reordering), so the server stays the source of truth.
  const [orderedAnnouncements, setOrderedAnnouncements] = useState<
    Announcement[]
  >([]);
  // eslint-disable-next-line checkstack/no-state-seed-in-effect -- intentional continuous mirror of the server list so a concurrent operator's reorder stays authoritative; each reorder saves immediately, so there is no unsaved draft to clobber.
  React.useEffect(() => {
    setOrderedAnnouncements(announcementsData?.announcements ?? []);
  }, [announcementsData]);

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= orderedAnnouncements.length) return;
    const next = [...orderedAnnouncements];
    [next[index], next[target]] = [next[target], next[index]];
    setOrderedAnnouncements(next);
    reorderMutation.mutate({ orderedIds: next.map((a) => a.id) });
  };

  // Fall back to the server list for the first paint before the sync effect
  // runs, so the table never flashes empty.
  const listedAnnouncements =
    orderedAnnouncements.length > 0 ? orderedAnnouncements : announcements;

  // Filter state lives in the URL, so a filtered view is shareable and survives
  // opening an announcement and coming back. The table applies the facets
  // itself; the page only needs to READ the state, to gate reordering.
  const filters = useDataTableFilters({ facetIds: announcementFacetIds });

  // A filter makes "move up/down" ambiguous - the neighbor being swapped with
  // may be off-screen - so reordering is held until the filters are cleared.
  // Same rule as the catalog's Groups tab.
  const reorderDisabled = reorderMutation.isPending || filters.active;

  // Create and edit open the full-page editor.
  const handleCreate = () =>
    void navigate(resolveRoute(announcementRoutes.routes.create));

  const handleDelete = async (id: string) => {
    const confirmed = await confirm.confirmDelete({
      type: "announcement",
      name: announcements.find((entry) => entry.id === id)?.title ?? "this announcement",
      loses: "Nobody sees it anymore.",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  // Announcement order is operator-controlled (the up/down arrows), and that
  // order is itself the "Order" column: sorting by it restores the persisted
  // order, and a third click on any header returns the table to it too. Every
  // other column sorts independently of it, because each row carries its own
  // canonical position rather than inferring it from its place on screen.
  const indexById = new Map<string, number>();
  for (const [index, a] of listedAnnouncements.entries()) {
    indexById.set(a.id, index);
  }

  const editHref = (a: Announcement) =>
    resolveRoute(announcementRoutes.routes.edit, { announcementId: a.id });

  const columns: ListColumns<Announcement> = {
    status: {
      // The DERIVED lifecycle state, so the filter stays correct as an
      // announcement's window opens and closes. It is a deliberately NEUTRAL
      // word: the severity beside the name owns the colored scale.
      value: (a) => ({
        status: "neutral",
        word: STATUS_LABELS[getAnnouncementStatus(a)],
      }),
      // By lifecycle (active -> inactive), matching the stat strip's order,
      // then by impact (critical -> info).
      sortValue: (a) =>
        announcementStatusRank[getAnnouncementStatus(a)] * 10 +
        announcementSeverityRank[a.severity],
      filterValue: (a) => getAnnouncementStatus(a),
      filterOptions: STATUS_FILTER_OPTIONS,
    },
    name: {
      id: "title",
      text: (a) => a.title,
      to: editHref,
      badge: (a) => <SeverityBadge severity={a.severity} />,
    },
    facts: [
      {
        id: "display",
        header: "Display",
        priority: "low",
        card: true,
        width: "11rem",
        // The icon's own caption, so the sort order matches its tooltip.
        sortValue: (a) => DISPLAY_MODE_LABELS[a.displayMode],
        searchValue: (a) => DISPLAY_MODE_LABELS[a.displayMode],
        cell: (a) => <DisplayModeIcon mode={a.displayMode} />,
      },
      {
        id: "visibility",
        header: "Visibility",
        priority: "medium",
        card: true,
        width: "10rem",
        sortValue: (a) => VISIBILITY_LABELS[a.visibility],
        searchValue: (a) => VISIBILITY_LABELS[a.visibility],
        filterValue: (a) => a.visibility,
        filterOptions: VISIBILITY_FILTER_OPTIONS,
        cell: (a) => <VisibilityIcon visibility={a.visibility} />,
      },
      timeColumn({
        id: "created",
        header: "Created",
        // The raw timestamp sorts; the cell shows "3 days ago".
        value: (a) => a.createdAt,
      }),
    ],
    actions: (a) => {
      const index = indexById.get(a.id) ?? 0;
      return {
        primary: { kind: "edit", to: editHref(a) },
        more: [{ kind: "delete", onClick: () => void handleDelete(a.id) }],
        controls: (
          <ReorderControls
            index={index}
            count={listedAnnouncements.length}
            disabled={reorderDisabled}
            filtered={filters.active}
            onMove={(direction) => handleMove(index, direction)}
          />
        ),
      };
    },
  };

  const severityFacet: DataTableFacet<Announcement> = {
    id: "severity",
    label: "Severity",
    options: SEVERITY_FILTER_OPTIONS,
    value: (a) => a.severity,
  };

  // The header carries "New announcement" as the structural `createAction`;
  // while the list is empty the empty state (`ownsCreateAction`) replaces it,
  // so a create button shows once.
  const createAction = (
    <Tip
      plugin={announcementPluginMetadata}
      id="create"
      gate={{ procedure: announcementContract.createAnnouncement }}
      title="Broadcast portal-wide"
      description="An announcement is a banner everyone sees, unlike an incident (about one system) or a notification (sent to followers). Use it for planned downtime, new features, or policy changes."
      side="bottom"
      align="end"
    >
      <Button onClick={handleCreate}>
        <Plus className="h-4 w-4 mr-2" />
        New announcement
      </Button>
    </Tip>
  );

  return (
    <SettingsPageLayout
      width="table"
      title="Announcements"
      description="Banners and messages shown to everyone in your organization."
      loading={accessLoading}
      allowed={canManage}
      createAction={createAction}
    >
      {announcementsQuery.state === "ready" && announcements.length > 0 ? (
        <AnnouncementStatSummary announcements={announcements} />
      ) : null}

      <QueryBoundary
        query={announcementsQuery}
        resource="announcements"
        loading={
          <div className="p-12 flex justify-center">
            <LoadingSpinner />
          </div>
        }
        empty={
          <EmptyState
            icon={<Megaphone className="size-10" />}
            title="No announcements yet"
            description="Announcements show a message to everyone who uses Checkstack, such as planned downtime, new features, or news that is not about one system."
            steps={[
              "Click “New announcement” and write a short, clear title.",
              "Pick a severity (info, warning, critical). This controls color and prominence.",
              "Choose visibility (everyone, or signed-in users only) and where it shows (banner, dashboard or both).",
            ]}
            actions={createAction}
            ownsCreateAction
          />
        }
        isEmpty={() => announcements.length === 0}
      >
        {() => (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              The order here is the order users see.
            </p>
            <DataTable
              noun={{ singular: "announcement", plural: "announcements" }}
              data={listedAnnouncements}
              columns={columns}
              facets={[severityFacet]}
              getRowId={(a) => a.id}
              // Search and the filters are the table's own; the page only
              // reads the state (from the URL) to gate reordering.
              filters={filters.state}
              onFiltersChange={filters.setState}
              onClearFilters={filters.clear}
              // The "no announcements at all" case is handled above, before the
              // table renders, so this table deliberately declares NO
              // `emptyState`: it would win over "No announcements match" once
              // filters empty the row set.
            />
          </div>
        )}
      </QueryBoundary>
    </SettingsPageLayout>
  );
};

export const AnnouncementManagePage = wrapInSuspense(
  AnnouncementManageContent,
);
