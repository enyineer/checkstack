import React from "react";
import { Info, Zap } from "lucide-react";
import { cn, Tooltip } from "@checkstack/ui";
import type { ImpactType } from "@checkstack/dependency-common";
import {
  presentDependencyImpact,
  type DependencyDirection,
  type ImpactTone,
} from "../utils/impact.logic";

/**
 * Per-tone chip classes. Deliberately NEUTRAL - impact is a static edge
 * attribute, not a live status, so it never uses the status (red/amber) palette
 * that would read as "impacted right now". Severity is ranked by emphasis
 * (foreground vs muted) and by the label, while the row's health dot remains the
 * only color-coded live signal.
 */
const impactToneClass: Record<ImpactTone, string> = {
  critical: "border-border bg-surface-inset text-foreground",
  degraded: "border-border/70 bg-surface-inset text-muted-foreground",
  informational: "border-border/60 bg-surface-inset text-muted-foreground",
};

/**
 * Impact chip for a dependency edge. Describes what the edge DOES to the system
 * ("On failure: stops working") rather than a live status: a neutral chip (no status
 * color) with an impact icon (not a status dot) and a direction-aware tooltip
 * spelling out the exact consequence, so it can't be misread as the neighbor
 * being down right now.
 */
export function ImpactChip({
  impactType,
  direction,
  systemName,
  neighborName,
}: {
  impactType: ImpactType;
  direction: DependencyDirection;
  systemName: string;
  neighborName: string;
}): React.ReactNode {
  const { label, description, tone } = presentDependencyImpact({
    impactType,
    direction,
    systemName,
    neighborName,
  });
  const Icon = tone === "informational" ? Info : Zap;
  return (
    <Tooltip content={description}>
      <span
        tabIndex={0}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
          impactToneClass[tone],
        )}
      >
        <Icon className="size-3" aria-hidden />
        {label}
      </span>
    </Tooltip>
  );
}
