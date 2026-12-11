import React, { useMemo } from "react";
import { STATUS_WORD, type StatusOrNeutral } from "@checkstack/common";
import type { SystemSignalTone } from "@checkstack/catalog-common";
import {
  Card,
  CardContent,
  DynamicIcon,
  AnimatedCounter,
  StatusGlyph,
  cn,
  statusKindStyles,
} from "@checkstack/ui";
import type { SeverityCounts } from "../logic/triageProblems";
import { resolveProblemToneStyle } from "./problemToneStyles";

/** The all-clear headline, in the glossary word ("Up"), never "healthy". */
const ALL_UP = `All systems ${STATUS_WORD.up.toLowerCase()}`;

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
 * The dashboard's fleet-health overview. It leads with the actionable figure -
 * how many systems need attention (or an all-clear) - in the dominant
 * severity's tone, backed by a proportional composition bar showing the
 * healthy-vs-problem mix at a glance. Beneath the bar, a color-dot legend
 * (dots matching the bar segments) breaks down the counts and doubles as a
 * filter for the problem list; "Healthy" is informational only, since healthy
 * systems intentionally stay out of the problem view.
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
  const { caption, tone } = useMemo<{
    caption: string;
    tone: StatusOrNeutral;
  }>(() => {
    if (problemsCount === 0) {
      return { caption: ALL_UP, tone: "up" };
    }
    if (counts.error > 0) {
      return { caption: "Critical issues active", tone: "down" };
    }
    if (counts.warn > 0) {
      return { caption: "Degraded performance", tone: "degraded" };
    }
    return { caption: "Worth a look", tone: "neutral" };
  }, [problemsCount, counts.error, counts.warn]);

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
    // A size container: the header lays out for its own width, so it reads
    // well as a narrow dashboard widget too.
    <Card className="overflow-hidden @container">
      <CardContent className="flex flex-col gap-3 p-4 @sm:gap-4 @sm:p-6">
        {/* Headline: the actionable figure (or all-clear), severity-toned. */}
        {problemsCount === 0 ? (
          <div className="flex items-center gap-3">
            <span className="hidden size-11 shrink-0 items-center justify-center rounded-lg bg-surface-inset text-status-up-text @[16rem]:flex">
              <DynamicIcon name="ShieldCheck" className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="text-base font-semibold leading-tight text-foreground @sm:text-lg">
                {ALL_UP}
              </p>
              <p className="text-xs text-muted-foreground">
                <AnimatedCounter value={systemsCount} />{" "}
                {systemsCount === 1 ? "system" : "systems"} monitored
              </p>
            </div>
          </div>
        ) : (
          <div className="flex items-baseline gap-3">
            <span
              className={cn(
                "font-mono text-3xl font-bold leading-none numeric @sm:text-4xl",
                statusKindStyles[tone].text,
              )}
            >
              <AnimatedCounter value={problemsCount} />
            </span>
            <div className="min-w-0">
              <p className="text-sm text-muted-foreground">
                of {systemsCount}{" "}
                {problemsCount === 1 ? "system needs" : "systems need"} attention
              </p>
              <p
                className={cn(
                  "flex items-center gap-1.5 text-sm font-medium",
                  statusKindStyles[tone].text,
                )}
              >
                <StatusGlyph status={tone} />
                {caption}
              </p>
            </div>
          </div>
        )}

        {/* Proportional composition bar: worst-first, colour only on signal;
            the legend below names every segment with its glyph and word. */}
        {barTotal > 0 && (
          <div
            className="flex h-2.5 w-full gap-px overflow-hidden rounded bg-surface-inset"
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
            severities double as problem-list filters; Up is informational
            (healthy systems stay out of the problem view). */}
        <div className="flex flex-wrap items-center gap-1">
          {filters.map((f) => {
            const active = activeTone === f.tone;
            return (
              <button
                key={f.tone}
                type="button"
                aria-pressed={active}
                onClick={() => onToneSelect(active ? null : f.tone)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring @sm:px-3",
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
          <span className="inline-flex items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm text-muted-foreground @sm:px-3">
            <LegendMark status="up" />
            <span className="font-semibold tabular-nums text-foreground">
              {healthyCount}
            </span>
            <span>{STATUS_WORD.up}</span>
          </span>
        </div>
      </CardContent>
    </Card>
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
