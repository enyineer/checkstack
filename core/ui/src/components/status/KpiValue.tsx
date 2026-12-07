import * as React from "react";
import type { StatusKind } from "@checkstack/common";
import { cn } from "../../utils";
import { StatusGlyph } from "./StatusGlyph";
import { statusKindStyles } from "./status-styles";

export interface KpiValueProps {
  value: string | number;
  /** Unit after the value, rendered at 0.6em in muted ink ("ms", "%"). */
  unit?: string;
  /** `card` = 20px, `kpi` (default) = 40px, `wall` = 64px. */
  size?: "card" | "kpi" | "wall";
  /**
   * Colours the number, always together with a glyph so status never rests
   * on hue alone.
   */
  status?: StatusKind;
  className?: string;
}

const sizeClass: Record<NonNullable<KpiValueProps["size"]>, string> = {
  card: "text-xl",
  kpi: "text-kpi",
  wall: "text-wall",
};

const glyphSize: Record<NonNullable<KpiValueProps["size"]>, 10 | 12 | 16> = {
  card: 10,
  kpi: 12,
  wall: 16,
};

/** A big tabular number in mono with an optional muted unit. */
export const KpiValue: React.FC<KpiValueProps> = ({
  value,
  unit,
  size = "kpi",
  status,
  className,
}) => (
  <span
    className={cn(
      "inline-flex items-center gap-2 font-mono font-bold numeric",
      sizeClass[size],
      status ? statusKindStyles[status].text : "text-foreground",
      className,
    )}
  >
    {status && <StatusGlyph status={status} size={glyphSize[size]} />}
    <span>
      {value}
      {unit && <span className="unit font-medium">{unit}</span>}
    </span>
  </span>
);
