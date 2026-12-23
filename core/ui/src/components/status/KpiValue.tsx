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
   * Colours the number, always together with a glyph so status never rests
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
 * A number reads in mono (tabular, slashed-free); a WORD value ("Healthy",
 * "Never", "No data") reads in the sans face, like every other label, so a
 * text tile does not look like code.
 */
const looksNumeric = (value: string | number): boolean =>
  typeof value === "number" || /^[+\-\u2212~<>]?\s?\d/.test(value);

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
      "inline-flex max-w-full items-center gap-2 font-bold",
      looksNumeric(value) ? "font-mono numeric" : "font-sans",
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
