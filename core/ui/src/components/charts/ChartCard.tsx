import React from "react";
import { cn } from "../../utils";
import { CardContent, CardHeader, CardTitle } from "../Card";

/**
 * The chart-card chrome as a class string, for surfaces that need the same
 * skin with a custom body (e.g. a hero status banner). Porcelain cards are
 * flat (opaque surface + 1px border, no gradient or shadow) on every device,
 * so `isLowPower` no longer changes the result; it stays in the signature for
 * backwards compatibility.
 */
export function chartCardChromeClass(_options: {
  isLowPower: boolean;
}): string {
  return "overflow-hidden rounded-[var(--d-card-r)] border border-border bg-card";
}

export interface ChartCardProps {
  /** Small muted title under (or instead of) the hero value. */
  title: string;
  /** Optional large number-led readout, e.g. "99.2%" or "142ms". */
  heroValue?: string;
  /** Optional right-aligned header content (chips, actions). */
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
}

/**
 * Chart-card chrome: a flat Porcelain card (opaque surface, 1px border,
 * density-aware radius) with a number-led header (value over muted label).
 */
export const ChartCard: React.FC<ChartCardProps> = ({
  title,
  heroValue,
  actions,
  children,
  className,
  contentClassName,
}) => {
  return (
    <div
      className={cn(chartCardChromeClass({ isLowPower: false }), className)}
    >
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
          <div className="min-w-0">
            {heroValue !== undefined && (
              <span className="block text-3xl font-bold leading-none tabular-nums text-foreground">
                {heroValue}
              </span>
            )}
            <CardTitle
              className={cn(
                "truncate text-xs font-normal text-muted-foreground",
                heroValue !== undefined && "mt-1",
              )}
            >
              {title}
            </CardTitle>
          </div>
          {/* min-w-0 + flex-wrap lets a wide actions cluster (e.g. a date-range
              filter with custom pickers) wrap onto its own line instead of
              overflowing the overflow-hidden card and becoming unreachable. */}
          {actions && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {actions}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className={contentClassName}>{children}</CardContent>
    </div>
  );
};
