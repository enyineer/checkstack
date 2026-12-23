import React, { useState } from "react";
import { Calendar, ChevronDown, ChevronRight } from "lucide-react";
import { formatDateTime } from "../formatting/date";
import { EmptyState } from "./EmptyState";
import { MarkdownBlock, type MentionResolver } from "./Markdown";
import { resolveEffectiveStatuses } from "./StatusUpdateTimeline.logic";
import { visibilityLabel } from "./VisibilityBadge";
import { focusRing, touchTarget } from "../utils";

export interface TimelineItem {
  /** Unique identifier for the item */
  id: string;
  /** Date/time of the item for sorting */
  date: Date | string;
}

/**
 * The timeline's rail axis, as a Tailwind `left-*` class.
 *
 * Every dot and the rail itself centre on THIS axis. Exported so a plugin
 * writing a custom `renderDot` cannot re-derive the offset slightly differently
 * - which is exactly how the rail and its dots drifted apart before.
 */
export const TIMELINE_RAIL_LEFT = "left-4";

export interface TimelineDotProps {
  /**
   * Tone classes for the dot - typically `statusKindStyles[kind].fill`. Positioning
   * and sizing are owned by this component; pass colour only.
   */
  className?: string;
  /** Rendered inside the dot (an icon). Enlarges it to fit. */
  children?: React.ReactNode;
}

/**
 * A dot on the timeline rail, centred on {@link TIMELINE_RAIL_LEFT}.
 *
 * Use this rather than hand-positioning a `<span>` in a `renderDot`: the
 * centring maths is subtle (translate, not a hard-coded left edge) and four
 * separate copies of it had already diverged.
 */
export function TimelineDot({
  className = "",
  children,
}: TimelineDotProps): React.ReactElement {
  const size = children ? "size-6" : "size-3";
  return (
    <span
      className={`absolute top-0.5 -translate-x-1/2 inline-flex items-center justify-center rounded-sm border-2 border-background ${TIMELINE_RAIL_LEFT} ${size} ${className}`}
    >
      {children}
    </span>
  );
}

export interface TimelineProps<T extends TimelineItem> {
  /** Array of timeline items to display */
  items: T[];
  /** Render function for each timeline item's content */
  renderItem: (item: T, index: number) => React.ReactNode;
  /** Optional render function for the dot indicator. Return null to use default dot. */
  renderDot?: (item: T, index: number) => React.ReactNode;
  /** Sort order for items. Defaults to "desc" (newest first) */
  sortOrder?: "asc" | "desc";
  /** Empty state title */
  emptyTitle?: string;
  /** Empty state description */
  emptyDescription?: string;
  /** Maximum height before scrolling (CSS value or Tailwind class) */
  maxHeight?: string;
  /** Whether to show the timeline dots and line. Defaults to true */
  showTimeline?: boolean;
  /** Custom className for the container */
  className?: string;
}

/**
 * A generic timeline component for displaying chronological items.
 * Uses render props for full customization of item content.
 *
 * @example
 * ```tsx
 * <Timeline
 *   items={[{ id: "1", date: new Date(), message: "Investigating" }]}
 *   renderItem={(update) => (
 *     <div className="p-4 rounded-lg border">
 *       <p>{update.message}</p>
 *       <span className="text-xs text-muted-foreground">
 *         {formatDateTime(update.date)}
 *       </span>
 *     </div>
 *   )}
 *   emptyTitle="No updates"
 * />
 * ```
 */
export function Timeline<T extends TimelineItem>({
  items,
  renderItem,
  renderDot,
  sortOrder = "desc",
  emptyTitle = "No items",
  emptyDescription = "No items to display.",
  maxHeight,
  showTimeline = true,
  className = "",
}: TimelineProps<T>): React.ReactElement {
  if (items.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  // Sort items by date
  const sortedItems = [...items].toSorted((a, b) => {
    const diff = new Date(b.date).getTime() - new Date(a.date).getTime();
    return sortOrder === "desc" ? diff : -diff;
  });

  const containerClass = maxHeight
    ? `overflow-y-auto ${
        maxHeight.startsWith("max-h-") ? maxHeight : `max-h-[${maxHeight}]`
      }`
    : "";

  const defaultDot = (index: number) => (
    <TimelineDot
      className={index === 0 ? "bg-primary" : "bg-border-strong"}
    />
  );

  return (
    <div className={`${containerClass} ${className}`.trim()}>
      {showTimeline ? (
        <div className="relative">
          {/* The rail. `-translate-x-1/2` centres its 2px width ON the rail
              axis; anchoring the left EDGE at `left-4` (as this once did) put
              the rail's centre at 16.25px while every dot centres at 16px, so
              each dot sat a hair off the line it hangs from. */}
          <div
            className={`absolute top-2 bottom-2 w-0.5 -translate-x-1/2 bg-border ${TIMELINE_RAIL_LEFT}`}
          />

          <div className="space-y-6">
            {sortedItems.map((item, index) => (
              <div key={item.id} className="relative pl-10">
                {/* Timeline dot */}
                {renderDot ? renderDot(item, index) : defaultDot(index)}
                {renderItem(item, index)}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedItems.map((item, index) => (
            <div key={item.id}>{renderItem(item, index)}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Convenience wrapper for status updates (common use case)
// ============================================================================

/**
 * A prior version of a status update, archived when the update was edited in
 * place. Timestamps may be `Date` or ISO string (the wire form is a string).
 */
export interface StatusUpdateEditSnapshot<TStatus extends string = string> {
  message: string;
  statusChange?: TStatus;
  visibility?: string;
  /** The published time this version carried before the edit. */
  createdAt: Date | string;
  /** When this version was superseded (the edit timestamp). */
  editedAt: Date | string;
}

export interface StatusUpdate<TStatus extends string = string> {
  id: string;
  message: string;
  statusChange?: TStatus;
  createdAt: Date | string;
  createdByName?: string;
  /**
   * Set when the update was edited in place (see the edit/delete affordances).
   * Surfaces an "edited" marker in the meta line so the timeline stays honest.
   */
  editedAt?: Date | string | null;
  /**
   * Prior versions of this update, oldest first. Manager-only: the owning plugin
   * only supplies this to managers (the read path strips it otherwise). When
   * present and non-empty, the "edited" marker becomes an expandable disclosure
   * that reveals the history of edits; otherwise a plain "edited" is shown.
   */
  editHistory?: StatusUpdateEditSnapshot<TStatus>[];
}

export interface StatusUpdateTimelineProps<
  TStatus extends string,
  T extends StatusUpdate<TStatus>,
> {
  /** Array of status updates to display */
  updates: T[];
  /**
   * Renders a status as a badge with a WORD. Required: the timeline only knows
   * the stored value ("in_progress"), which must never reach the screen.
   */
  renderStatusBadge: (status: TStatus) => React.ReactNode;
  /**
   * Optional per-item metadata rendered in the header row (e.g. a visibility
   * lock/eye badge for internal or logged-in-only updates). Kept generic so
   * the owning plugin decides what to show.
   */
  renderMeta?: (item: T) => React.ReactNode;
  /**
   * Optional per-item action controls (e.g. edit / delete) rendered at the top
   * right of each item. The owning plugin supplies the buttons AND their
   * capability gating, so the timeline stays presentation-only.
   */
  renderActions?: (item: T) => React.ReactNode;
  /**
   * Optional per-item rail dot.
   *
   * The owning plugin decides WHICH dimension gets the hue - see the "at most
   * one colored dimension per row" rule on `StatusBadge`. A domain with
   * both an urgency and a lifecycle (incidents) colours the URGENCY here;
   * a domain with only a lifecycle (maintenance) colours that. Build the dot
   * with {@link TimelineDot} so it stays centred on the rail.
   *
   * `statusInEffect` is the status the record was IN when this update was
   * posted, which is what a lifecycle-coloured dot wants: an update that
   * changed nothing inherits the last status set before it rather than
   * dropping to a barely-visible neutral. The timeline computes it over its
   * own sort order (see {@link resolveEffectiveStatuses}) because a caller
   * holding only one item cannot. It is `undefined` only when NO update at or
   * before this one changed status - fall back to the record's own tone then.
   */
  renderDot?: (
    item: T,
    index: number,
    statusInEffect: TStatus | undefined
  ) => React.ReactNode;
  /**
   * Resolves cross-entity mentions in update messages for THIS context. Omit on
   * a surface where references should not be linkable - they then render as
   * plain text (see `MentionResolver`).
   */
  resolveMention?: MentionResolver;
  /** Empty state title */
  emptyTitle?: string;
  /** Empty state description */
  emptyDescription?: string;
  /** Maximum height before scrolling */
  maxHeight?: string;
  /** Whether to show the timeline dots and line */
  showTimeline?: boolean;
  /** Custom className for the container */
  className?: string;
}

/**
 * A specialized timeline for status updates.
 * Wraps the generic Timeline component with status-update-specific rendering.
 * Uses generics to preserve the status type from the update items.
 */
export function StatusUpdateTimeline<
  TStatus extends string,
  T extends StatusUpdate<TStatus>,
>({
  updates,
  renderStatusBadge,
  renderMeta,
  renderActions,
  renderDot,
  resolveMention,
  emptyTitle = "No status updates",
  emptyDescription = "No status updates have been posted yet.",
  maxHeight,
  showTimeline = true,
  className = "",
}: StatusUpdateTimelineProps<TStatus, T>): React.ReactElement {
  // Map updates to timeline items (StatusUpdate uses createdAt, TimelineItem uses date)
  const timelineItems = updates.map((update) => ({
    ...update,
    date: update.createdAt,
  }));

  // The status each update was posted UNDER, keyed by id.
  //
  // Keyed by id, not index: `Timeline` sorts its own copy, so the index a
  // `renderDot` receives indexes the SORTED list while `updates` arrives in
  // whatever order the caller held. An id lookup is order-proof.
  const effectiveByUpdateId = React.useMemo(() => {
    const newestFirst = [...updates].toSorted(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const effective = resolveEffectiveStatuses(
      newestFirst.map((u) => u.statusChange as TStatus | undefined)
    );
    return new Map(newestFirst.map((u, i) => [u.id, effective[i]]));
  }, [updates]);

  return (
    <Timeline
      items={timelineItems}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      maxHeight={maxHeight}
      showTimeline={showTimeline}
      className={className}
      {...(renderDot
        ? {
            renderDot: (item: (typeof timelineItems)[number], index: number) =>
              renderDot(item, index, effectiveByUpdateId.get(item.id)),
          }
        : {})}
      renderItem={(update) => (
        <StatusUpdateTimelineItem
          update={update}
          showTimeline={showTimeline}
          renderBadge={renderStatusBadge}
          renderMeta={renderMeta}
          renderActions={renderActions}
          {...(resolveMention ? { resolveMention } : {})}
        />
      )}
    />
  );
}

// ============================================================================
// Single timeline item (its own component so the edit-history disclosure can
// hold local open/closed state without lifting it into the list).
// ============================================================================

interface StatusUpdateTimelineItemProps<
  TStatus extends string,
  T extends StatusUpdate<TStatus> & { date: Date | string },
> {
  update: T;
  showTimeline: boolean;
  renderBadge: (status: TStatus) => React.ReactNode;
  renderMeta?: (item: T) => React.ReactNode;
  renderActions?: (item: T) => React.ReactNode;
  resolveMention?: MentionResolver;
}

function StatusUpdateTimelineItem<
  TStatus extends string,
  T extends StatusUpdate<TStatus> & { date: Date | string },
>({
  update,
  showTimeline,
  renderBadge,
  renderMeta,
  renderActions,
  resolveMention,
}: StatusUpdateTimelineItemProps<TStatus, T>): React.ReactElement {
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = update.editHistory ?? [];
  const hasHistory = history.length > 0;

  return (
    <div
      className={
        showTimeline
          ? "p-4 rounded-lg border border-border bg-card"
          : "p-3 bg-card rounded-lg border border-border text-sm"
      }
    >
      {/* Below `sm` the badge and actions sit ABOVE a full-width message, so the
          message is never squeezed to a word per line next to them. */}
      <div className="mb-2 flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-start sm:justify-between">
        {/* BLOCK markdown, so headings, lists, and separate paragraphs in an
            operator's update render as authored. The inline <Markdown> was used
            here and maps every paragraph to a <span> with no heading/list
            renderers at all, which read as "markdown is ignored" - while the
            editor's own preview (MarkdownBlock) showed the author otherwise.
            Sanitized inside the component (rehype-sanitize), which matters
            because this timeline is also reached from the public status page.
            `min-w-0 flex-1` keeps a long line from squeezing the actions beside
            it now that the body is a block element. */}
        <MarkdownBlock
          className="min-w-0 flex-1 text-foreground"
          {...(resolveMention ? { resolveMention } : {})}
        >
          {update.message}
        </MarkdownBlock>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {renderMeta?.(update)}
          {update.statusChange && renderBadge(update.statusChange as TStatus)}
          {renderActions?.(update)}
        </div>
      </div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <Calendar className="h-3 w-3" />
        <span>
          {formatDateTime(update.date)}
        </span>
        {update.createdByName && (
          <>
            <span>•</span>
            <span>by {update.createdByName}</span>
          </>
        )}
        {update.editedAt && (
          <>
            <span>•</span>
            {hasHistory ? (
              // Manager view: the "edited" marker is a disclosure revealing the
              // history of prior versions.
              <button
                type="button"
                onClick={() => setHistoryOpen((o) => !o)}
                aria-expanded={historyOpen}
                className={`inline-flex items-center gap-0.5 rounded-sm italic underline decoration-dotted underline-offset-2 hover:text-foreground ${focusRing} ${touchTarget}`}
              >
                {historyOpen ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                <span>
                  edited ({history.length})
                </span>
              </button>
            ) : (
              <span className="italic">edited</span>
            )}
          </>
        )}
      </div>

      {hasHistory && historyOpen && (
        <div className="mt-3 space-y-2 border-t border-border pt-3">
          <p className="text-xs font-medium text-muted-foreground">
            Edit history
          </p>
          {/* Newest prior version first so the list reads most-recent-change
              down to the original. */}
          {history.toReversed().map((snapshot, index) => (
            <div
              key={index}
              className="rounded-md border border-border bg-surface-inset p-2 text-xs"
            >
              <div className="mb-1 flex flex-wrap items-center gap-1.5 text-muted-foreground">
                <span>
                  {formatDateTime(snapshot.editedAt)}
                </span>
                {snapshot.statusChange && (
                  <>
                    <span>•</span>
                    {renderBadge(snapshot.statusChange)}
                  </>
                )}
                {snapshot.visibility && (
                  <>
                    <span>•</span>
                    <span>{visibilityLabel({ visibility: snapshot.visibility })}</span>
                  </>
                )}
              </div>
              <MarkdownBlock
                className="text-foreground/80"
                {...(resolveMention ? { resolveMention } : {})}
              >
                {snapshot.message}
              </MarkdownBlock>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
