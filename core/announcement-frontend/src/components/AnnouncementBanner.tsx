import React, { useState, useCallback, Suspense } from "react";
import {
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  AnnouncementApi,
  announcementSeverityToKind,
  type Announcement,
} from "@checkstack/announcement-common";
import { cn, statusKindStyles, usePerformance } from "@checkstack/ui";

// The banner lives in the app shell (rendered on every page), but its Markdown
// body only renders when an announcement is expanded. Lazy-load MarkdownBlock so
// the ~98 KB react-markdown chunk stays OUT of the shell's first-paint graph.
const MarkdownBlock = React.lazy(() =>
  import("@checkstack/ui").then((m) => ({ default: m.MarkdownBlock })),
);
import {
  Info,
  AlertTriangle,
  AlertOctagon,
  X,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

const DISMISSED_STORAGE_KEY = "checkstack-dismissed-announcements";

/**
 * Returns a severity-specific icon component.
 */
function SeverityIcon({ severity }: { severity: Announcement["severity"] }) {
  switch (severity) {
    case "critical": {
      return <AlertOctagon className="h-4 w-4 flex-shrink-0" />;
    }
    case "warning": {
      return <AlertTriangle className="h-4 w-4 flex-shrink-0" />;
    }
    default: {
      return <Info className="h-4 w-4 flex-shrink-0" />;
    }
  }
}

/**
 * Porcelain banner styling: an opaque card strip with a hairline, the title in
 * ink, and the severity carried by the icon in its status colour
 * (`announcementSeverityToKind`: critical -> down, warning -> degraded, info ->
 * neutral). No tinted fill.
 */
function getSeverityStyles(severity: Announcement["severity"]): {
  icon: string;
} {
  return {
    icon: statusKindStyles[announcementSeverityToKind({ severity })].text,
  };
}

/**
 * Get dismissed announcement IDs from localStorage (for anonymous users).
 */
function getLocalDismissedIds(): Set<string> {
  try {
    const stored = localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!stored) return new Set();
    const ids: unknown = JSON.parse(stored);
    if (Array.isArray(ids)) {
      return new Set(ids.filter((id): id is string => typeof id === "string"));
    }
    return new Set();
  } catch {
    return new Set();
  }
}

/**
 * Add an announcement ID to the localStorage dismissed set.
 */
function saveLocalDismissedId(id: string) {
  const current = getLocalDismissedIds();
  current.add(id);
  localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify([...current]));
}

/**
 * A single banner strip for one announcement. Without `onDismiss` (the
 * editor's preview) it has no dismiss button.
 */
export function AnnouncementBannerStrip({
  announcement,
  onDismiss,
}: {
  announcement: Announcement;
  onDismiss?: (id: string) => void;
}) {
  const { isLowPower } = usePerformance();
  const [expanded, setExpanded] = useState(false);
  const styles = getSeverityStyles(announcement.severity);

  // Only show expand toggle if the message is longer than just the title
  const hasExpandableContent = announcement.message.length > 0;

  return (
    <div
      className={cn(
        "border-b border-border bg-card px-4 py-2",
        !isLowPower && "transition-colors duration-200",
      )}
    >
      <div className="flex items-center gap-3 max-w-7xl mx-auto">
        <span className={styles.icon}>
          <SeverityIcon severity={announcement.severity} />
        </span>

        <span className="text-sm font-medium text-foreground flex-1">
          {announcement.title}
        </span>

        {hasExpandableContent && (
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className={cn(
              "p-1 rounded text-muted-foreground hover:bg-hover hover:text-foreground",
              !isLowPower && "transition-colors",
            )}
            // Named after its announcement: with several banners, a screen
            // reader user must know which one a control acts on.
            aria-label={`Details of ${announcement.title}`}
            aria-expanded={expanded}
          >
            {expanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        )}

        {onDismiss && (
          <button
            type="button"
            onClick={() => onDismiss(announcement.id)}
            className={cn(
              "p-1 rounded text-muted-foreground hover:bg-hover hover:text-foreground",
              !isLowPower && "transition-colors",
            )}
            aria-label={`Dismiss ${announcement.title}`}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {expanded && hasExpandableContent && (
        <div className="max-w-7xl mx-auto mt-2 pl-7 pb-1">
          <div className="text-sm opacity-90">
            <Suspense fallback={null}>
              <MarkdownBlock size="sm">{announcement.message}</MarkdownBlock>
            </Suspense>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Global announcement banner component.
 * Renders active banner announcements as slim strips above the navbar.
 *
 * Must be rendered in App.tsx outside of auth-gated areas since it needs
 * to work for unauthenticated users viewing public announcements.
 */
export const AnnouncementBanner: React.FC = () => {
  const announcementClient = usePluginClient(AnnouncementApi);
  const [localDismissedIds, setLocalDismissedIds] = useState<Set<string>>(() =>
    getLocalDismissedIds(),
  );

  // The banner sits above the whole app on every page (anonymous too). It has
  // no empty state to fall into: a denied, loading or failed read shows no
  // strip, and the Home cards surface a failed read.
  const announcementsRead = announcementClient.getActiveAnnouncements.useGatedQuery();
  const data = readyData(announcementsRead);

  // Server-side dismiss — extract stable mutate function to avoid re-renders
  const { mutate: dismissOnServer } =
    announcementClient.dismissAnnouncement.useMutation();

  // Filter to banner-visible announcements
  const bannerAnnouncements = React.useMemo(() => {
    if (!data?.announcements) return [];

    // Preserve the operator-defined order the backend returns; only filter.
    return data.announcements
      .filter((a) => a.displayMode === "banner" || a.displayMode === "both")
      .filter((a) => !localDismissedIds.has(a.id));
  }, [data?.announcements, localDismissedIds]);

  const handleDismiss = useCallback(
    (id: string) => {
      // Always save to localStorage (works for anonymous and authenticated)
      saveLocalDismissedId(id);
      setLocalDismissedIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });

      // Also dismiss server-side (fire-and-forget, silently fails for anonymous)
      dismissOnServer({ id });
    },
    [dismissOnServer],
  );

  if (bannerAnnouncements.length === 0) {
    return <></>;
  }

  return (
    <div className="w-full">
      {bannerAnnouncements.map((announcement) => (
        <AnnouncementBannerStrip
          key={announcement.id}
          announcement={announcement}
          onDismiss={handleDismiss}
        />
      ))}
    </div>
  );
};
