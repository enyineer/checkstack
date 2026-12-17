import React from "react";
import { STATUS_WORD, type StatusOrNeutral } from "@checkstack/common";
import type { SystemSignalTone } from "@checkstack/catalog-common";
import { StatusGlyph, cn, statusKindStyles } from "@checkstack/ui";
import type { SeverityCounts } from "../logic/triageProblems";
import { fleetHealthCaption } from "../logic/fleetHealth.logic";
import { resolveProblemToneStyle } from "./problemToneStyles";

/** One segment of the composition bar (worst-first). */
interface BarSegment {
  key: string;
  label: string;
  count: number;
  /** Status kind: the bar fill and the legend glyph share its colour. */
  status: StatusOrNeutral;
}

/** A clickable severity in the legend (doubles as a problem-list filter). */
interface LegendFilter {
  tone: SystemSignalTone;
  label: string;
  count: number;
  status: StatusOrNeutral;
}

interface FleetHealthHeaderProps {
  systemsCount: number;
  problemsCount: number;
  counts: SeverityCounts;
  healthyCount: number;
  activeTone: SystemSignalTone | null;
  onToneSelect: (tone: SystemSignalTone | null) => void;
  isLowPower: boolean;
}

/**
 * The summary block at the top of the System health section: one headline
 * line (how many systems need attention, in the dominant severity's tone),
 * a proportional composition bar showing the healthy-vs-problem mix, and a
 * glyph legend that breaks down the counts and doubles as a filter for the
 * problem list ("Up" is informational: healthy systems stay out of the problem
 * view). It is a block of the section frame, not a card of its own.
 */
export const FleetHealthHeader: React.FC<FleetHealthHeaderProps> = ({
  systemsCount,
  problemsCount,
  counts,
  healthyCount,
  activeTone,
  onToneSelect,
  isLowPower,
}) => {
  const { caption, tone } = fleetHealthCaption({ problemsCount, counts });

  const segments: BarSegment[] = [
    { key: "error", label: "critical", count: counts.error, status: "down" },
    { key: "warn", label: "degraded", count: counts.warn, status: "degraded" },
    { key: "info", label: "watch", count: counts.info, status: "neutral" },
    { key: "healthy", label: STATUS_WORD.up.toLowerCase(), count: healthyCount, status: "up" },
  ];
  const barTotal = segments.reduce((sum, s) => sum + s.count, 0);
  const barLabel = segments
    .filter((s) => s.count > 0)
    .map((s) => `${s.count} ${s.label}`)
    .join(", ");

  const filters: LegendFilter[] = (["error", "warn", "info"] as const).map(
    (filterTone) => {
      const style = resolveProblemToneStyle(filterTone);
      return {
        tone: filterTone,
        label: style.label,
        count: counts[filterTone],
        status: style.status,
      };
    },
  );

  return (
    <div className="space-y-2 px-4 py-2.5">
      <p className="flex flex-wrap items-center gap-x-2 text-sm">
        {problemsCount === 0 ? (
          <span className="text-muted-foreground">
            {systemsCount} {systemsCount === 1 ? "system" : "systems"} monitored
          </span>
        ) : (
          <>
            <span className="font-semibold tabular-nums text-foreground">
              {problemsCount} of {systemsCount}
            </span>
            <span className="text-muted-foreground">
              {problemsCount === 1 ? "system needs" : "systems need"} attention
            </span>
            <span
              className={cn(
                "flex items-center gap-1.5 font-medium",
                statusKindStyles[tone].text,
              )}
            >
              <StatusGlyph status={tone} />
              {caption}
            </span>
          </>
        )}
      </p>

      {/* Proportional composition bar: worst-first, colour only on signal;
          the legend below names every segment with its glyph and word. */}
      {barTotal > 0 && (
        <div
          className="flex h-2 w-full gap-px overflow-hidden rounded bg-surface-inset"
          role="img"
          aria-label={`Fleet composition: ${barLabel}`}
        >
          {segments
            .filter((s) => s.count > 0)
            .map((s) => (
              <div
                key={s.key}
                className={statusKindStyles[s.status].fill}
                style={{ width: `${(s.count / barTotal) * 100}%` }}
              />
            ))}
        </div>
      )}

      {/* Legend tied to the bar: status glyphs match the segments. The three
          severities double as problem-list filters; Up is informational. */}
      <div className="-mx-2 flex flex-wrap items-center gap-1">
        {filters.map((f) => {
          const active = activeTone === f.tone;
          return (
            <button
              key={f.tone}
              type="button"
              aria-pressed={active}
              onClick={() => onToneSelect(active ? null : f.tone)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                !isLowPower && "transition-colors",
                active
                  ? "border-border-strong bg-selection text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-hover",
              )}
            >
              <LegendMark status={f.status} />
              <span className="font-semibold tabular-nums text-foreground">
                {f.count}
              </span>
              <span>{f.label}</span>
            </button>
          );
        })}
        <span className="inline-flex items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm text-muted-foreground">
          <LegendMark status="up" />
          <span className="font-semibold tabular-nums text-foreground">
            {healthyCount}
          </span>
          <span>{STATUS_WORD.up}</span>
        </span>
      </div>
    </div>
  );
};

/**
 * Legend marker matching a composition-bar segment: the status glyph, or a
 * plain muted square for the neutral "Watch" segment (neutral has no glyph).
 */
const LegendMark: React.FC<{ status: StatusOrNeutral }> = ({ status }) =>
  status === "neutral" ? (
    <span className="size-2 shrink-0 bg-muted-foreground" aria-hidden />
  ) : (
    <StatusGlyph status={status} size={8} />
  );
