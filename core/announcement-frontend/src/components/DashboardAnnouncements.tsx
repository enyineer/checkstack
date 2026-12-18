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
  MarkdownBlock,
  SectionCard,
  SectionCardAction,
  SectionCardList,
  SectionCardMessage,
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
 * One announcement as an expandable row of the section frame. Severity reads
 * from the leading icon (in its status colour) and a `StatusBadge` (glyph +
 * word).
 */
export function AnnouncementCard({ announcement }: { announcement: Announcement }) {
  const { isLowPower } = usePerformance();
  const [expanded, setExpanded] = useState(false);
  const kind = announcementSeverityToKind({ severity: announcement.severity });

  return (
    <li className="@container">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className={cn(
          "flex min-h-10 w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          !isLowPower && "transition-colors",
        )}
      >
        <SeverityIcon
          severity={announcement.severity}
          className={cn("h-4 w-4 flex-shrink-0", statusKindStyles[kind].text)}
        />
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
          {announcement.title}
        </span>
        <StatusBadge
          size="sm"
          status={kind}
          label={SEVERITY_LABELS[announcement.severity]}
          className="hidden @sm:inline-flex"
        />
        {expanded ? (
          <ChevronUp aria-hidden className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
        ) : (
          <ChevronDown aria-hidden className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="px-4 pb-3 pl-11 text-sm text-muted-foreground">
          <MarkdownBlock size="sm">{announcement.message}</MarkdownBlock>
        </div>
      )}
    </li>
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
   * Fold to the header ("Announcements, 2 active"), as Home's lower band does
   * while Home is red. The header toggle reports through `onCollapsedChange`.
   * Without `onCollapsedChange` the section is not foldable.
   */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
}> = ({ skipShownAsBanner = false, collapsed = false, onCollapsedChange }) => {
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
      <SectionCard title="Announcements" icon={<Megaphone />}>
        <SectionCardMessage
          tone="error"
          action={
            <SectionCardAction onClick={() => void announcementsRead.refetch()}>
              Retry
            </SectionCardAction>
          }
        >
          Could not load announcements
        </SectionCardMessage>
      </SectionCard>
    );
  }

  // Denied, loading or none to show: the section does not show up.
  if (announcementsRead.state !== "ready" || dashboardAnnouncements.length === 0) {
    return <></>;
  }

  return (
    <SectionCard
      title="Announcements"
      icon={<Megaphone />}
      collapsible={onCollapsedChange !== undefined}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      summary={`${dashboardAnnouncements.length} active`}
      className={cn(!isLowPower && "animate-in fade-in duration-300")}
    >
      <SectionCardList>
        {dashboardAnnouncements.map((announcement) => (
          <AnnouncementCard
            key={announcement.id}
            announcement={announcement}
          />
        ))}
      </SectionCardList>
    </SectionCard>
  );
};
