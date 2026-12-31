import React from "react";
import { ChevronDown, MoveRight, TrendingDown, TrendingUp } from "lucide-react";
import type { StatusKind } from "@checkstack/common";
import { cn, focusRing } from "../../utils";
import { KpiValue } from "../status/KpiValue";
import type { Tone } from "../tone";
import { usePerformance } from "../PerformanceProvider";
import { Sparkline } from "./Sparkline";
import type { DeltaDirection } from "./chart-math";

/** Tile tone -> status kind. The value is painted by `KpiValue`, which pairs the color with a glyph. */
const toneStatus: Record<Tone, StatusKind | undefined> = {
  neutral: undefined,
  muted: "nodata",
  info: undefined,
  success: "up",
  warning: "degraded",
  danger: "down",
};

/** News about a change: it is good, bad or neither. */
type DeltaTone = Extract<Tone, "neutral" | "success" | "danger">;

const deltaToneClass: Record<DeltaTone, string> = {
  success: "text-[hsl(var(--status-ok))]",
  danger: "text-[hsl(var(--status-down))]",
  neutral: "text-muted-foreground",
};

const directionIcon: Record<DeltaDirection, React.ComponentType<{ className?: string }>> = {
  up: TrendingUp,
  down: TrendingDown,
  flat: MoveRight,
};

export interface StatTileDelta {
  /** Preformatted change text, e.g. "+12 ms" or "-3%". */
  text: string;
  direction: DeltaDirection;
  /** Whether the change is good/bad news for THIS metric. */
  tone: DeltaTone;
}

export interface StatTileProps {
  label: string;
  /** Preformatted current value, unit included. */
  value: string | number;
  /** One muted line under the value: what it is compared with, or since when. */
  note?: React.ReactNode;
  /**
   * `plain` has no frame of its own, for a figure inside a card that is already
   * there. Default `card`.
   */
  variant?: "card" | "plain";
  /** Tints the value text, never the whole card. Default `neutral` (plain foreground). */
  tone?: Tone;
  /** Optional trend chip next to the value. */
  delta?: StatTileDelta;
  /** Optional word-sized sparkline under the value. */
  sparkline?: {
    values: ReadonlyArray<number | null>;
    tone?: Tone;
    ariaLabel: string;
  };
  /**
   * Optional compact footer under the value for non-numeric histories (e.g. a
   * ribbon). Rendered instead of `sparkline` when both are set.
   */
  footer?: React.ReactNode;
  /** Full title shown on hover (e.g. the qualified collector id). */
  hoverTitle?: string;
  /** Controlled expansion; when set with `onExpandedChange`, the tile is a button. */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  /** Expanded body (a full chart). Rendered only while `expanded`. */
  children?: React.ReactNode;
  className?: string;
}

/**
 * Compact metric tile: muted label over a `KpiValue` (tabular digits), an
 * optional tone-colored trend chip (icon + text, never hue alone), and a
 * word-sized sparkline. With `onExpandedChange` the tile becomes a disclosure
 * button whose expanded body renders a full chart below the summary row.
 */
export const StatTile: React.FC<StatTileProps> = ({
  label,
  value,
  note,
  variant = "card",
  tone = "neutral",
  delta,
  sparkline,
  footer,
  hoverTitle,
  expanded = false,
  onExpandedChange,
  children,
  className,
}) => {
  const { isLowPower } = usePerformance();
  const expandable = onExpandedChange !== undefined;
  const DeltaIcon = delta === undefined ? undefined : directionIcon[delta.direction];

  const summary = (
    <>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <span
          className="truncate text-xs text-muted-foreground"
          title={hoverTitle}
        >
          {label}
        </span>
        {expandable && (
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-muted-foreground",
              !isLowPower && "transition-transform duration-150",
              expanded && "rotate-180",
            )}
            aria-hidden
          />
        )}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <KpiValue
          size="card"
          value={value}
          status={toneStatus[tone]}
          // A long value (a URL path) wraps inside the tile.
          className="max-w-full [overflow-wrap:anywhere]"
        />
        {delta && DeltaIcon && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 text-xs font-medium tabular-nums",
              deltaToneClass[delta.tone],
            )}
          >
            <DeltaIcon className="h-3 w-3" aria-hidden />
            {delta.text}
          </span>
        )}
      </div>
      {note !== undefined && (
        <div className="mt-1 text-xs text-muted-foreground">{note}</div>
      )}
      {footer === undefined ? (
        sparkline && (
          <div className="mt-2">
            <Sparkline
              values={sparkline.values}
              tone={sparkline.tone}
              width={160}
              ariaLabel={sparkline.ariaLabel}
              className="w-full"
            />
          </div>
        )
      ) : (
        <div className="mt-2">{footer}</div>
      )}
    </>
  );

  return (
    <div
      className={cn(
        variant === "card" && "rounded-lg border border-border bg-card",
        className,
      )}
    >
      {expandable ? (
        <button
          type="button"
          onClick={() => onExpandedChange?.(!expanded)}
          aria-expanded={expanded}
          className={cn(
            "block w-full rounded-lg p-3 text-left",
            "hover:bg-surface-inset",
            focusRing,
            !isLowPower && "transition-colors",
          )}
        >
          {summary}
        </button>
      ) : (
        <div className={variant === "card" ? "p-3" : undefined}>{summary}</div>
      )}
      {expandable && expanded && children !== undefined && (
        <div
          className={cn(
            "border-t border-border/60 p-3",
            !isLowPower && "animate-in fade-in duration-150",
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
};
