import * as React from "react";
import { STATUS_WORD, type StatusOrNeutral } from "@checkstack/common";
import { cn } from "../../utils";
import {
  GLYPH_COLOR_VAR,
  GLYPH_DASH,
  GLYPH_PARTS,
  GLYPH_STROKE,
  GLYPH_VIEWBOX,
  type GlyphPart,
} from "./StatusGlyph.logic";

export type StatusGlyphSize = 8 | 10 | 12 | 16;

export interface StatusGlyphProps {
  /** The status to draw. `neutral` draws nothing (lifecycle words carry no glyph). */
  status: StatusOrNeutral;
  /** Rendered size in px. Defaults to 10. */
  size?: StatusGlyphSize;
  /**
   * Accessible name. Without it the glyph is decorative (`aria-hidden`) and
   * MUST sit next to the status word; with it the glyph stands alone as an
   * image.
   */
  label?: string;
  className?: string;
}

function GlyphPartEl({ part, color }: { part: GlyphPart; color: string }) {
  switch (part.kind) {
    case "rect": {
      return part.fill ? (
        <rect x={part.x} y={part.y} width={part.w} height={part.h} fill={color} />
      ) : (
        <rect
          x={part.x}
          y={part.y}
          width={part.w}
          height={part.h}
          fill="none"
          stroke={color}
          strokeWidth={GLYPH_STROKE}
          strokeDasharray={part.dashed ? GLYPH_DASH : undefined}
        />
      );
    }
    case "polygon": {
      return (
        <polygon
          points={part.points.map(([x, y]) => `${x},${y}`).join(" ")}
          fill={color}
        />
      );
    }
    case "line": {
      return (
        <line
          x1={part.x1}
          y1={part.y1}
          x2={part.x2}
          y2={part.y2}
          stroke={color}
          strokeWidth={GLYPH_STROKE}
        />
      );
    }
  }
}

/**
 * The Porcelain status glyph: a distinct SHAPE per status (filled square,
 * half-filled square, diamond, hatched square, dashed outline, two bars), so
 * status never depends on hue alone. Static by design: no pulse, no glow.
 */
export const StatusGlyph: React.FC<StatusGlyphProps> = ({
  status,
  size = 10,
  label,
  className,
}) => {
  if (status === "neutral") return <></>;
  const color = `hsl(var(${GLYPH_COLOR_VAR[status]}))`;
  const a11y = label
    ? { role: "img" as const, "aria-label": label }
    : { "aria-hidden": true as const };
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${GLYPH_VIEWBOX} ${GLYPH_VIEWBOX}`}
      data-status={status}
      className={cn("inline-block shrink-0", className)}
      {...a11y}
    >
      {label ? <title>{label}</title> : undefined}
      {GLYPH_PARTS[status].map((part, index) => (
        <GlyphPartEl key={index} part={part} color={color} />
      ))}
    </svg>
  );
};

/** Default word for a status (re-exported for callers that render their own text). */
export function statusWord({ status }: { status: StatusOrNeutral }): string {
  return status === "neutral" ? "" : STATUS_WORD[status];
}
