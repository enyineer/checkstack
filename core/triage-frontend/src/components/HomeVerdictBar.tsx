import React from "react";
import { Link } from "react-router";
import { AlertTriangle } from "lucide-react";
import type { StatusOrNeutral } from "@checkstack/common";
import {
  ExtensionSlot,
  HomeVerdictWarningSlot,
} from "@checkstack/frontend-api";
import {
  TriageSummarySlot,
  type GetIssuesOutput,
  type TriageSummaryContext,
  type TriageTone,
} from "@checkstack/triage-common";
import {
  SectionCardAction,
  SegmentedControl,
  StatusGlyph,
  cn,
  formatNumber,
  statusKindStyles,
} from "@checkstack/ui";
import { HomeVerdictBarSkeleton, VerdictFrame } from "./HomeTriageSkeleton";
import { summaryCounts } from "../logic/home-table.logic";
import type { AttentionRows } from "../logic/attention-rows.logic";
import {
  VERDICT_WORDS,
  coverageNotes,
  outsideScopeText,
  verdictHeadline,
  type VerdictTone,
} from "../logic/verdict.logic";

/** The bucket mark: a status glyph, or a muted square for neutral "watch". */
const BucketMark: React.FC<{ status: StatusOrNeutral }> = ({ status }) =>
  status === "neutral" ? (
    <span className="size-2 shrink-0 bg-muted-foreground" aria-hidden />
  ) : (
    <StatusGlyph status={status} size={8} />
  );

const ITEM_CLASSES =
  "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm text-muted-foreground [@media(pointer:coarse)]:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const HEADLINE_TEXT: Readonly<Record<VerdictTone, string>> = {
  red: "text-foreground",
  amber: "text-foreground",
  green: statusKindStyles.up.text,
  neutral: "text-muted-foreground",
};

/** What the bar shows: a skeleton, "Couldn't check", or the verdict. */
export type HomeVerdictBarProps =
  | { state: "loading" }
  | { state: "error"; onRetry: () => void }
  | {
      state: "ready";
      data: GetIssuesOutput;
      rows: AttentionRows;
      /** A bucket the list is filtered to (the counts are toggles). */
      activeTone: TriageTone | null;
      onToneChange: (tone: TriageTone | null) => void;
      /** The Systems area, for the Up count; undefined when not installed. */
      systemsHref: string | undefined;
      slotContext: TriageSummaryContext | undefined;
      onRetry: () => void;
      /** Switch the scope to All (from "1 more outside My teams"). */
      onShowAll: () => void;
    };

/**
 * Home's verdict (A) in one sentence: "1 critical incident, 2 systems down",
 * what lies outside the chosen scope, how many systems are up, warning chips
 * other plugins contribute (queue lag), and what Home could not check. Counts
 * to filter by show only when there is something to tell apart. It never reads
 * green while coverage is incomplete, never says a zero, and a failed read
 * says so and that it is tried again.
 */
export const HomeVerdictBar: React.FC<HomeVerdictBarProps> = (props) => {
  if (props.state === "loading") return <HomeVerdictBarSkeleton />;
  if (props.state === "error") {
    return (
      <VerdictFrame>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex items-center gap-2" role="alert">
            <AlertTriangle aria-hidden className="size-4 shrink-0 text-warning" />
            <span className="font-medium">Couldn't check, trying again</span>
          </span>
          <SectionCardAction onClick={props.onRetry}>Try again</SectionCardAction>
          <ExtensionSlot slot={HomeVerdictWarningSlot} />
        </div>
      </VerdictFrame>
    );
  }

  const {
    data,
    rows,
    activeTone,
    onToneChange,
    systemsHref,
    slotContext,
    onRetry,
    onShowAll,
  } = props;
  const headline = verdictHeadline({ rows, data });
  const buckets = summaryCounts({ rows: [...rows.open, ...rows.handled] });
  const outside = outsideScopeText({
    rows,
    outsideScope: data.outsideScope,
    scopeLabel: data.scopeInfo.label,
    hasInScope: headline.tone === "red" || headline.tone === "amber",
  });
  const notes = coverageNotes({ data });
  const up = data.healthy.count ?? 0;
  const noData = data.healthy.noData ?? 0;
  // The all-clear sentence already says how many are up.
  const saysUp = headline.tone === "green" || headline.tone === "neutral";
  const upCount = (
    <>
      <BucketMark status="up" />
      <span className="font-semibold tabular-nums text-foreground">{formatNumber(up)}</span>
      <span>{VERDICT_WORDS.up}</span>
    </>
  );
  return (
    <VerdictFrame>
      <div className="space-y-1">
        <div
          role="group"
          aria-label="Health verdict"
          className="flex flex-wrap items-center gap-x-2 gap-y-1"
        >
          {headline.text && (
            <span className="inline-flex min-w-0 items-center gap-2 px-1 text-sm font-semibold">
              {headline.tone !== "neutral" && (
                <StatusGlyph
                  status={
                    headline.tone === "green"
                      ? "up"
                      : headline.worst === "error"
                        ? "down"
                        : "degraded"
                  }
                  size={10}
                />
              )}
              <span className={HEADLINE_TEXT[headline.tone]}>{headline.text}</span>
            </span>
          )}
          {outside && (
            <span className="inline-flex items-center gap-1 px-1 text-sm text-muted-foreground">
              {outside}
              <SectionCardAction
                onClick={onShowAll}
                aria-label={`Show ${outside}`}
              >
                Show
              </SectionCardAction>
            </span>
          )}
          {(buckets.length > 1 || activeTone !== null) && (
            <SegmentedControl<TriageTone>
              ariaLabel="Filter by health"
              size="sm"
              mode="optional"
              value={activeTone}
              onValueChange={onToneChange}
              options={buckets.map((item) => ({
                value: item.tone,
                label: item.word,
                count: item.count,
                icon: <BucketMark status={item.status} />,
                ariaLabel: item.filterLabel,
              }))}
            />
          )}
          {up > 0 &&
            !saysUp &&
            (systemsHref ? (
              <Link to={systemsHref} className={cn(ITEM_CLASSES, "hover:bg-hover")}>
                {upCount}
              </Link>
            ) : (
              <span className={ITEM_CLASSES}>{upCount}</span>
            ))}
          {noData > 0 && !saysUp && (
            <span className={ITEM_CLASSES}>
              <BucketMark status="nodata" />
              <span className="font-semibold tabular-nums text-foreground">
                {formatNumber(noData)}
              </span>
              <span>{VERDICT_WORDS.noData}</span>
            </span>
          )}
          <ExtensionSlot slot={HomeVerdictWarningSlot} />
          {slotContext && (
            <ExtensionSlot slot={TriageSummarySlot} context={slotContext} />
          )}
        </div>
        {notes.map((note) => (
          <p
            key={note.kind}
            className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground"
          >
            <AlertTriangle aria-hidden className="size-3.5 shrink-0 text-warning" />
            <span>{note.text}</span>
            <span aria-hidden>·</span>
            {note.action === "retry" ? (
              <SectionCardAction onClick={onRetry}>Try again</SectionCardAction>
            ) : (
              <span>ask an admin</span>
            )}
          </p>
        ))}
      </div>
    </VerdictFrame>
  );
};
