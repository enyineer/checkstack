import type { StatusOrNeutral } from "@checkstack/common";
import { formatNumber, KpiValue, StatusBadge, NO_VALUE } from "@checkstack/ui";

export interface CountTileProps {
  label: string;
  value: number | undefined;
  icon: React.ComponentType<{ className?: string }>;
  /** The bucket's status (`jobStateToKind`): completed up, failed down, else neutral. */
  status: StatusOrNeutral;
}

/**
 * A number-led stat tile for the queue health KPIs (Porcelain: a flat card).
 * The value is the hero figure; the bucket reads as a `StatusBadge` (glyph +
 * word), so status never rests on hue alone and buckets with no health
 * meaning (pending, processing) stay neutral words.
 */
export const CountTile = ({ label, value, icon: Icon, status }: CountTileProps) => (
  <div className="rounded-lg border border-border bg-card p-[var(--d-pad)]">
    <div className="flex items-center justify-between gap-2">
      <StatusBadge size="sm" status={status} label={label} />
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </div>

    <div className="mt-3">
      <KpiValue
        value={value === undefined ? NO_VALUE : formatNumber(value)}
        size="card"
      />
      <div className="mt-1 text-xs text-muted-foreground">jobs</div>
    </div>
  </div>
);
