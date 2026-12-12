import React from "react";
import type { ReadScope } from "@checkstack/frontend-api";
import {
  Card,
  CardContent,
  DynamicIcon,
  AnimatedCounter,
  StatusBadge,
} from "@checkstack/ui";
import { allClearWording } from "../logic/coverage";

/**
 * The dashboard's resting state: a calm hero shown when no system the caller
 * can see has a problem. A flat Porcelain card (no glow, no gradient); the up
 * status is carried by the glyph + word badge. `AnimatedCounter` already
 * jumps straight to its value on low-power devices.
 *
 * It only says "All clear" when every issue source answered and the caller
 * sees every system: a result filtered to the caller's grants, or one with
 * unchecked sources, gets the narrower "No problems found" wording.
 */
export const DashboardAllClear: React.FC<{
  /** `null` when the server cannot tell how many systems are healthy. */
  systemsCount: number | null;
  /** Every issue source answered (none inaccessible or failed). */
  complete: boolean;
  /** The scope of the issues read ("visible": filtered to the caller's grants). */
  scope: ReadScope;
  /** The "Not checked (...)" note, when sources could not be checked. */
  coverageNote?: string | null;
  /** Kept for API stability; the flat card has no effects left to degrade. */
  isLowPower: boolean;
}> = ({ systemsCount, complete, scope, coverageNote }) => {
  const wording = allClearWording({ systemsCount, complete, scope });
  return (
    <Card className="relative overflow-hidden @container">
      <CardContent className="relative flex flex-col items-center px-4 py-6 text-center @sm:px-6 @md:py-14">
        <div className="mb-3 flex size-11 items-center justify-center rounded-lg bg-surface-inset text-status-up-text @md:mb-5 @md:size-14">
          <DynamicIcon name="ShieldCheck" className="h-7 w-7" />
        </div>
        {systemsCount !== null && (
          <>
            {/* Number-led hero: how many systems are healthy is the dominant figure. */}
            <p className="font-mono text-3xl font-bold leading-none numeric text-status-up-text">
              <AnimatedCounter value={systemsCount} />
            </p>
            <p className="mt-1.5 text-xs font-medium text-muted-foreground">
              {scope === "visible" ? "systems you can see healthy" : "systems healthy"}
            </p>
          </>
        )}
        <StatusBadge status="up" label={wording.badge} size="sm" className="mt-4" />
        <p className="mt-3 max-w-prose text-xs text-muted-foreground">
          {wording.sentence}
        </p>
        {coverageNote && (
          <p className="mt-2 max-w-prose text-xs text-muted-foreground">
            {coverageNote}
          </p>
        )}
      </CardContent>
    </Card>
  );
};
