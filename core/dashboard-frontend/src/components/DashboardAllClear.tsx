import React from "react";
import {
  Card,
  CardContent,
  DynamicIcon,
  AnimatedCounter,
  StatusBadge,
} from "@checkstack/ui";

/**
 * The dashboard's resting state: a calm "all clear" hero shown when every
 * monitored system is healthy. A flat Porcelain card (no glow, no gradient);
 * the up status is carried by the glyph + word badge. `AnimatedCounter`
 * already jumps straight to its value on low-power devices.
 */
export const DashboardAllClear: React.FC<{
  systemsCount: number;
  /** Kept for API stability; the flat card has no effects left to degrade. */
  isLowPower: boolean;
}> = ({ systemsCount }) => {
  return (
    <Card className="relative overflow-hidden @container">
      <CardContent className="relative flex flex-col items-center px-4 py-6 text-center @sm:px-6 @md:py-14">
        <div className="mb-3 flex size-11 items-center justify-center rounded-lg bg-surface-inset text-status-up-text @md:mb-5 @md:size-14">
          <DynamicIcon name="ShieldCheck" className="h-7 w-7" />
        </div>
        {/* Number-led hero: how many systems are healthy is the dominant figure. */}
        <p className="font-mono text-3xl font-bold leading-none numeric text-status-up-text">
          <AnimatedCounter value={systemsCount} />
        </p>
        <p className="mt-1.5 text-xs font-medium text-muted-foreground">
          systems healthy
        </p>
        <StatusBadge status="up" label="All clear" size="sm" className="mt-4" />
        <p className="mt-3 max-w-prose text-xs text-muted-foreground">
          All <AnimatedCounter value={systemsCount} /> systems are healthy.
          Nothing needs your attention right now.
        </p>
      </CardContent>
    </Card>
  );
};
