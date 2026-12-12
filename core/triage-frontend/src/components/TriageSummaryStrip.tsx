import React from "react";
import { Link } from "react-router";
import { STATUS_WORD, type StatusOrNeutral } from "@checkstack/common";
import { ExtensionSlot } from "@checkstack/frontend-api";
import {
  TriageSummarySlot,
  type GetIssuesOutput,
  type TriageSummaryContext,
  type TriageTone,
} from "@checkstack/triage-common";
import { StatusGlyph, cn, usePerformance } from "@checkstack/ui";
import { healthyCountText, summaryCounts } from "../logic/home-table.logic";

/** The bucket mark: a status glyph, or a muted square for neutral "watch". */
const BucketMark: React.FC<{ status: StatusOrNeutral }> = ({ status }) =>
  status === "neutral" ? (
    <span className="size-2 shrink-0 bg-muted-foreground" aria-hidden />
  ) : (
    <StatusGlyph status={status} size={8} />
  );

const ITEM_CLASSES =
  "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The summary strip above Home's table: "3 critical · 0 degraded · 0 watch ·
 * 18 healthy". Each problem count is a toggle that filters the table to that
 * bucket; the healthy count opens the Systems area. Plugins add items after
 * the counts through {@link TriageSummarySlot}.
 */
export const TriageSummaryStrip: React.FC<{
  data: GetIssuesOutput;
  activeTone: TriageTone | null;
  onToneChange: (tone: TriageTone | null) => void;
  /** The Systems area, for the healthy count; undefined when not installed. */
  systemsHref: string | undefined;
  slotContext: TriageSummaryContext;
}> = ({ data, activeTone, onToneChange, systemsHref, slotContext }) => {
  const { isLowPower } = usePerformance();
  const counts = summaryCounts({ groups: data.groups });
  const healthy = healthyCountText({ count: data.healthy.count });
  return (
    <div
      role="group"
      aria-label="Health summary"
      className="flex flex-wrap items-center gap-1"
    >
      {counts.map((item) => {
        const active = activeTone === item.tone;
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
            <span>{item.word}</span>
          </button>
        );
      })}
      {healthy &&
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
              {data.healthy.count}
            </span>
            <span>{STATUS_WORD.up.toLowerCase()}</span>
          </Link>
        ) : (
          <span className={cn(ITEM_CLASSES, "border-transparent text-muted-foreground")}>
            <BucketMark status="up" />
            {healthy}
          </span>
        ))}
      <ExtensionSlot slot={TriageSummarySlot} context={slotContext} />
    </div>
  );
};
