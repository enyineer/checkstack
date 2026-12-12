import { cn, KpiValue } from "@checkstack/ui";

/** Porcelain tile: a flat, opaque card with a 1px border. */
const TILE_CARD = "rounded-lg border border-border bg-card";

interface HitRateHeroProps {
  /** Pre-formatted hit-rate text (e.g. `"94.2%"` or `"—"`); rendered as-is. */
  value: string;
  icon: React.ComponentType<{ className?: string }>;
}

/**
 * The dominant runtime tile: a number-led hit-rate readout. Hit rate is a
 * descriptive workload metric, not a health signal - a low rate can be entirely
 * expected (a cold or write-heavy cache) - so no health tone/pill is applied.
 * Spans two columns on large screens, full width on mobile.
 */
export const HitRateHero = ({ value, icon: Icon }: HitRateHeroProps) => (
  <div
    className={cn(TILE_CARD, "p-[var(--d-pad)] sm:col-span-2 lg:col-span-2")}
  >
    <div className="flex items-center gap-2 text-muted-foreground">
      <Icon className="h-4 w-4" />
      <span className="text-xs font-medium">Hit rate</span>
    </div>
    <div className="mt-3">
      <KpiValue value={value} />
      <p className="mt-1 text-xs text-muted-foreground">hit rate</p>
    </div>
  </div>
);

interface SupportingTileProps {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
}

/**
 * A demoted supporting KPI tile (Keys / Memory / Hits): value-led with an
 * inset icon chip, on the same flat card as the hero at a smaller weight.
 */
export const SupportingTile = ({
  label,
  value,
  icon: Icon,
}: SupportingTileProps) => (
  <div
    className={cn(
      TILE_CARD,
      "flex items-center gap-3 px-4 py-3",
    )}
  >
    <span
      className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-inset"
      aria-hidden
    >
      <Icon className="h-4 w-4 text-muted-foreground" />
    </span>
    <div className="min-w-0">
      <div className="text-2xl font-semibold tabular-nums leading-none">
        {value}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{label}</div>
    </div>
  </div>
);
