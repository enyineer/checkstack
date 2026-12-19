import React from "react";
import { Link } from "react-router";
import { AlertTriangle } from "lucide-react";
import { STATUS_WORD, type StatusOrNeutral } from "@checkstack/common";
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
  StatusGlyph,
  cn,
  statusKindStyles,
  usePerformance,
} from "@checkstack/ui";
import { HomeVerdictBarSkeleton, VerdictFrame } from "./HomeTriageSkeleton";
import { summaryCounts } from "../logic/home-table.logic";
import {
  VERDICT_WORDS,
  coverageNotes,
  verdictCounts,
  verdictHeadline,
} from "../logic/verdict.logic";

/** The bucket mark: a status glyph, or a muted square for neutral "watch". */
const BucketMark: React.FC<{ status: StatusOrNeutral }> = ({ status }) =>
  status === "neutral" ? (
    <span className="size-2 shrink-0 bg-muted-foreground" aria-hidden />
  ) : (
    <StatusGlyph status={status} size={8} />
  );

const ITEM_CLASSES =
  "inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** What the bar shows: a skeleton, "Couldn't check", or the verdict. */
export type HomeVerdictBarProps =
  | { state: "loading" }
  | { state: "error"; onRetry: () => void }
  | {
      state: "ready";
      data: GetIssuesOutput;
      /** A bucket the table is filtered to (the counts are toggles). */
      activeTone: TriageTone | null;
      onToneChange: (tone: TriageTone | null) => void;
      /** The Systems area, for the Up count; undefined when not installed. */
      systemsHref: string | undefined;
      slotContext: TriageSummaryContext | undefined;
      onRetry: () => void;
    };

/**
 * Home's verdict (A): "1 Down · 1 Degraded · 0 Watch · 11 Up", the
 * acknowledged count, warning chips other plugins contribute (queue lag), and
 * what Home could not check. It never reads green while coverage is
 * incomplete, and a loading or failed read never shows zeros.
 */
export const HomeVerdictBar: React.FC<HomeVerdictBarProps> = (props) => {
  const { isLowPower } = usePerformance();
  if (props.state === "loading") return <HomeVerdictBarSkeleton />;
  if (props.state === "error") {
    return (
      <VerdictFrame>
        <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
          <AlertTriangle aria-hidden className="size-4 shrink-0 text-warning" />
          <span className="font-medium">Couldn&apos;t check</span>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <SectionCardAction onClick={props.onRetry}>Retry</SectionCardAction>
          <ExtensionSlot slot={HomeVerdictWarningSlot} />
        </div>
      </VerdictFrame>
    );
  }

  const { data, activeTone, onToneChange, systemsHref, slotContext, onRetry } = props;
  const counts = verdictCounts({ data });
  const buckets = summaryCounts({ groups: data.groups });
  const headline = verdictHeadline({ data });
  const notes = coverageNotes({ data });
  const headlineStyle =
    headline.tone === "green"
      ? statusKindStyles.up.text
      : headline.tone === "amber"
        ? statusKindStyles.degraded.text
        : "text-muted-foreground";
  return (
    <VerdictFrame>
      <div className="space-y-1">
      <div
        role="group"
        aria-label="Health verdict"
        className="flex items-center gap-1 max-md:flex-nowrap max-md:overflow-x-auto md:flex-wrap"
      >
        {buckets.map((item) => {
          const active = activeTone === item.tone;
          const word =
            item.tone === "error"
              ? VERDICT_WORDS.down
              : item.tone === "warn"
                ? VERDICT_WORDS.degraded
                : VERDICT_WORDS.watch;
          return (
            <button
              key={item.tone}
              type="button"
              aria-pressed={active}
              aria-label={item.filterLabel}
              // An empty bucket has nothing to filter to (unless it is the
              // active filter, which must stay clearable).
              disabled={item.count === 0 && !active}
              onClick={() => onToneChange(active ? null : item.tone)}
              className={cn(
                ITEM_CLASSES,
                !isLowPower && "transition-colors",
                active
                  ? "border-border-strong bg-selection text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-hover disabled:pointer-events-none disabled:opacity-60",
              )}
            >
              <BucketMark status={item.status} />
              <span className="font-semibold tabular-nums text-foreground">
                {item.count}
              </span>
              <span>{word}</span>
            </button>
          );
        })}
        {counts.up !== null &&
          (systemsHref ? (
            <Link
              to={systemsHref}
              className={cn(
                ITEM_CLASSES,
                "border-transparent text-muted-foreground hover:bg-hover",
              )}
            >
              <BucketMark status="up" />
              <span className="font-semibold tabular-nums text-foreground">
                {counts.up}
              </span>
              <span>{VERDICT_WORDS.up}</span>
            </Link>
          ) : (
            <span className={cn(ITEM_CLASSES, "border-transparent text-muted-foreground")}>
              <BucketMark status="up" />
              <span className="font-semibold tabular-nums text-foreground">
                {counts.up}
              </span>
              <span>{VERDICT_WORDS.up}</span>
            </span>
          ))}
        {counts.noData !== null && counts.noData > 0 && (
          <span className={cn(ITEM_CLASSES, "border-transparent text-muted-foreground")}>
            <BucketMark status="nodata" />
            <span className="font-semibold tabular-nums text-foreground">
              {counts.noData}
            </span>
            <span>{STATUS_WORD.nodata}</span>
          </span>
        )}
        {counts.acknowledged > 0 && (
          <span className="shrink-0 px-1 text-sm text-muted-foreground">
            {counts.acknowledged} acknowledged
          </span>
        )}
        {headline.text && (
          <span className={cn("shrink-0 px-1 text-sm font-medium", headlineStyle)}>
            {headline.text}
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
            <SectionCardAction onClick={onRetry}>Retry</SectionCardAction>
          ) : (
            <span>ask an admin</span>
          )}
        </p>
      ))}
      </div>
    </VerdictFrame>
  );
};
