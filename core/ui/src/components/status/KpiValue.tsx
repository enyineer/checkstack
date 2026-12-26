import * as React from "react";
import type { StatusKind } from "@checkstack/common";
import { cn } from "../../utils";
import { StatusGlyph } from "./StatusGlyph";
import { statusKindStyles } from "./status-styles";

export interface KpiValueProps {
  value: string | number;
  /** Unit after the value, rendered at 0.6em in muted ink ("ms", "%"). */
  unit?: string;
  /** `card` = 20px, `lg` = 30px, `kpi` (default) = 40px, `wall` = 64px. */
  size?: "card" | "lg" | "kpi" | "wall";
  /**
   * Colors the number, always together with a glyph so status never rests
   * on hue alone.
   */
  status?: StatusKind;
  className?: string;
}

const sizeClass: Record<NonNullable<KpiValueProps["size"]>, string> = {
  card: "text-xl",
  lg: "text-3xl",
  kpi: "text-kpi",
  wall: "text-wall",
};

const glyphSize: Record<NonNullable<KpiValueProps["size"]>, 10 | 12 | 16> = {
  card: 10,
  lg: 12,
  kpi: 12,
  wall: 16,
};

/**
 * THE big number: the normal typeface with equal-width digits, and an optional
 * muted unit. Never in the code typeface (guard: `big-number-mono`). For a
 * number with its label use `StatTile`.
 */
export const KpiValue: React.FC<KpiValueProps> = ({
  value,
  unit,
  size = "kpi",
  status,
  className,
}) => (
  <span
    className={cn(
      "numeric inline-flex max-w-full items-center gap-2 font-bold",
      sizeClass[size],
      status ? statusKindStyles[status].text : "text-foreground",
      className,
    )}
  >
    {status && <StatusGlyph status={status} size={glyphSize[size]} />}
    {/* A number wider than its tile breaks instead of leaving it. */}
    <span className="min-w-0 break-words">
      {value}
      {unit && <span className="unit font-medium">{unit}</span>}
    </span>
  </span>
);
