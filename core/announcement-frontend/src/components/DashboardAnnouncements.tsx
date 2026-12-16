import React, { useState } from "react";
import {
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  AnnouncementApi,
  announcementSeverityToKind,
  type Announcement,
} from "@checkstack/announcement-common";
import {
  cn,
  CollapsedSectionRow,
  MarkdownBlock,
  QueryErrorState,
  StatusBadge,
  statusKindStyles,
  usePerformance,
} from "@checkstack/ui";
import {
  Info,
  AlertTriangle,
  AlertOctagon,
  ChevronDown,
  ChevronUp,
  Megaphone,
} from "lucide-react";

/**
 * Returns the right icon for a severity level.
 */
function SeverityIcon({
  severity,
  className,
}: {
  severity: Announcement["severity"];
  className?: string;
}) {
  switch (severity) {
    case "critical": {
      return <AlertOctagon className={className} />;
    }
    case "warning": {
      return <AlertTriangle className={className} />;
    }
    default: {
      return <Info className={className} />;
    }
  }
}

/** Human-readable severity label for the pill. */
const SEVERITY_LABELS: Record<Announcement["severity"], string> = {
  critical: "Critical",
  warning: "Warning",
  info: "Info",
};

/**
 * A single compact announcement card with expand/collapse. Severity reads from
 * the leading icon (in its status colour) and a `StatusBadge` (glyph + word).
 */
export function AnnouncementCard({ announcement }: { announcement: Announcement }) {
  const { isLowPower } = usePerformance();
  const [expanded, setExpanded] = useState(false);
  const kind = announcementSeverityToKind({ severity: announcement.severity });

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-lg border border-border bg-card @container hover:border-border-strong",
        !isLowPower && "transition-colors duration-200",
      )}
    >
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className={cn(
          "flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left hover:bg-surface-inset",
          !isLowPower && "transition-colors",
        )}
      >
        <SeverityIcon
          severity={announcement.severity}
          className={cn("h-4 w-4 flex-shrink-0", statusKindStyles[kind].text)}
        />
        <span className="flex-1 truncate text-sm font-medium text-foreground">
          {announcement.title}
        </span>
        <StatusBadge
          size="sm"
          status={kind}
          label={SEVERITY_LABELS[announcement.severity]}
          className="hidden @sm:inline-flex"
        />
        {expanded ? (
          <ChevronUp className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div
          className={cn(
            "px-4 pb-3",
            !isLowPower && "animate-in slide-in-from-top-1 duration-200",
          )}
        >
          <div className="text-sm text-muted-foreground">
            <MarkdownBlock size="sm">{announcement.message}</MarkdownBlock>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The announcements shown as cards. On Home the banner already shows "both"
 * announcements at the top of every page, so Home lists only the
 * dashboard-only ones: one announcement, one placement (UX critic L9). Pure.
 */
export function selectCardAnnouncements<T extends { displayMode: string }>({
  announcements,
  skipShownAsBanner,
}: {
  announcements: readonly T[];
  skipShownAsBanner: boolean;
}): T[] {
  return announcements.filter(
    (a) =>
      a.displayMode === "dashboard" ||
      (a.displayMode === "both" && !skipShownAsBanner),
  );
}

/**
 * Dashboard announcement section.
 * Renders inside the Overview section as compact, expandable cards.
 * Only shows when there are active dashboard-mode announcements.
 */
export const DashboardAnnouncements: React.FC<{
  /** Leave out announcements the banner shows (Home: the banner is above). */
  skipShownAsBanner?: boolean;
  /**
   * Fold to ONE line ("Announcements, 2 active"), as Home's lower band does
   * while Home is red. `onExpand` then opens the cards.
   */
  collapsed?: boolean;
  onExpand?: () => void;
}> = ({ skipShownAsBanner = false, collapsed = false, onExpand }) => {
  const { isLowPower } = usePerformance();
  const announcementClient = usePluginClient(AnnouncementApi);

  // Realtime updates arrive via SignalAutoInvalidator on `[["announcement"]]`,
  // so the cached read stays fresh. It does not refetch on every mount: the app
  // remounts once when the auth plugin replaces the access placeholder, and
  // refetching on mount sent this read a second time on every page load.
  const announcementsRead = announcementClient.getActiveAnnouncements.useGatedQuery(
    { includeDismissed: true },
  );
  const announcements = readyData(announcementsRead)?.announcements;

  const dashboardAnnouncements = React.useMemo(() => {
    if (!announcements) return [];

    return selectCardAnnouncements({
      announcements,
      skipShownAsBanner,
    });
  }, [announcements, skipShownAsBanner]);

  // A failed read must not look like "no announcements": an operator may have
  // posted a critical one, so say it could not be loaded.
  if (announcementsRead.state === "error") {
    return (
      <QueryErrorState
        error={announcementsRead.error}
        resource="announcements"
        onRetry={() => void announcementsRead.refetch()}
      />
    );
  }

  // Denied, loading or none to show: the section does not show up.
  if (announcementsRead.state !== "ready" || dashboardAnnouncements.length === 0) {
    return <></>;
  }

  if (collapsed && onExpand) {
    return (
      <CollapsedSectionRow
        title="Announcements"
        summary={`${dashboardAnnouncements.length} active`}
        onExpand={onExpand}
      />
    );
  }

  return (
    <section
      className={cn(!isLowPower && "animate-in fade-in duration-300")}
    >
      <div className="flex items-center gap-2 mb-3">
        <Megaphone className="w-4 h-4 text-muted-foreground" />
        <h3 className="text-sm font-medium text-muted-foreground">
          Announcements
        </h3>
      </div>
      <div className="space-y-2">
        {dashboardAnnouncements.map((announcement) => (
          <AnnouncementCard
            key={announcement.id}
            announcement={announcement}
          />
        ))}
      </div>
    </section>
  );
};
